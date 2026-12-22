import '@mantine/core/styles.css';
import '@mantine/code-highlight/styles.css';
import '@mantine/dates/styles.css';
import '@mantine/tiptap/styles.css';
import '../src/styles/global.css';
import './styles/sdk.css';
import {
    assertUnreachable,
    FilterOperator,
    getEmbedDefaultWriteSpaceUuid,
    getErrorMessage,
    type AiThreadBinding,
    type CreateSavedChartVersion,
    type EmbedDashboard as EmbedDashboardType,
    type LanguageMap,
    type SavedChart,
    type SdkUiOverrides,
    type UiStringKey,
} from '@lightdash/common';
import { Portal, type MantineThemeOverride } from '@mantine/core';
import { useElementSize } from '@mantine/hooks';
import { ModalsProvider } from '@mantine/modals';
import {
    useCallback,
    useEffect,
    useId,
    useMemo,
    useRef,
    useState,
    type FC,
    type PropsWithChildren,
} from 'react';
import { createPortal } from 'react-dom';
import {
    MemoryRouter,
    Navigate,
    Outlet,
    Route,
    Routes,
    useLocation,
    useNavigate,
    type InitialEntry,
} from 'react-router';
import { createLightdashApi } from '../src/api';
import SuboptimalState from '../src/components/common/SuboptimalState/SuboptimalState';
import { AiAgentsCoreProvider } from '../src/ee/features/aiCopilot/components/Launcher/AiAgentsCoreProvider';
import { AgentContainerWidthContext } from '../src/ee/features/aiCopilot/hooks/useAgentMaxWidth';
import {
    type ChartSaveDestination,
    type DashboardInitialState,
    type SdkFilter,
} from '../src/ee/features/embed/EmbedDashboard/types';
import { useEmbedExploreKey } from '../src/ee/features/embed/EmbedExplore/useEmbedExploreKey';
import {
    LightdashEventType,
    type AppEventPayload,
    type ChartContentState,
    type ChartExportRequest,
    type ContentStateChangedPayload,
    type DashboardContentState,
    type ExploreContentState,
    type LightdashEvent,
    type LightdashEventHandler,
} from '../src/ee/features/embed/events/types';
import { embedContractClass } from '../src/ee/features/embed/styles/embedClassContract';
import { useEmbedRouteNavigation } from '../src/ee/features/embed/useEmbedRouteNavigation';
import AgentPage from '../src/ee/pages/AiAgents/AgentPage';
import AgentThreadPage from '../src/ee/pages/AiAgents/AgentThreadPage';
import AiAgentNewThreadPage from '../src/ee/pages/AiAgents/AiAgentNewThreadPage';
import AiAgentsNotAuthorizedPage from '../src/ee/pages/AiAgents/AiAgentsNotAuthorizedPage';
import EmbedAiAgentDashboard from '../src/ee/pages/EmbedAiAgentDashboard';
import EmbedChart from '../src/ee/pages/EmbedChart';
import EmbedDashboard from '../src/ee/pages/EmbedDashboard';
import EmbedExplore from '../src/ee/pages/EmbedExplore';
import {
    buildEmbedHash,
    getEmbedAiAgentThreadSetup,
    type EmbedAiAgentThreadSetup,
} from '../src/ee/providers/Embed/embedAiAgentThreadSetup';
import EmbedProvider from '../src/ee/providers/Embed/EmbedProvider';
import {
    type EmbedAiAgentThreadChange,
    type EmbedExploreChart,
    type EmbedExploreOptions,
    type InMemoryEmbed,
} from '../src/ee/providers/Embed/types';
import useEmbed from '../src/ee/providers/Embed/useEmbed';
import ErrorBoundary from '../src/features/errorBoundary/ErrorBoundary';
import { type MetricsCatalogFilter } from '../src/features/metricsCatalog/types';
import { useCreateMutation } from '../src/hooks/dashboard/useDashboard';
import ChartColorMappingContextProvider from '../src/hooks/useChartColorConfig/ChartColorMappingContextProvider';
import { useAccount } from '../src/hooks/user/useAccount';
import MetricsCatalogPage from '../src/pages/MetricsCatalog';
import AbilityProvider from '../src/providers/Ability/AbilityProvider';
import ActiveJobProvider from '../src/providers/ActiveJob/ActiveJobProvider';
import AppProvider from '../src/providers/App/AppProvider';
import FullscreenProvider from '../src/providers/Fullscreen/FullscreenProvider';
import { LightdashApiContext } from '../src/providers/LightdashApi/LightdashApiContext';
import MantineProvider from '../src/providers/MantineProvider';
import { PortalTargetContext } from '../src/providers/PortalTarget/PortalTargetContext';
import ReactQueryProvider from '../src/providers/ReactQuery/ReactQueryProvider';
import ThirdPartyServicesProvider from '../src/providers/ThirdPartyServicesProvider';
import TrackingProvider from '../src/providers/Tracking/TrackingProvider';
import { useResolvedColorScheme } from '../src/providers/useResolvedColorScheme';
import type { ColorScheme, ColorSchemePreference } from '../src/theme/colors';
import { setToInMemoryStorage } from '../src/utils/inMemoryStorage';
import {
    createLightdashApiClient,
    type LightdashAiAgentThread,
    type LightdashAiAgentThreadResults,
    type LightdashApiClientConfig,
    type LightdashContentItem,
    type LightdashContentResults,
    type LightdashSdkApiAuth,
    type ListAiAgentThreadsOptions,
    type ListContentOptions,
} from './api';
import {
    createSdkErrorReporter,
    toSdkError,
    toSdkRequestError,
    type SdkError,
    type SdkErrorHandler,
    type SdkErrorKind,
} from './errors';
import { useLightdashAiAgentThreads, useLightdashContent } from './hooks';
import { SDK_SCOPE_CLASS } from './styles/scope.json';

const LIGHTDASH_SDK_INSTANCE_URL_LOCAL_STORAGE_KEY =
    '__lightdash_sdk_instance_url';
const LIGHTDASH_SDK_VERSION_LOCAL_STORAGE_KEY = '__lightdash_sdk_version';

type BaseProps = {
    instanceUrl: string;
    token: Promise<string> | string;
    theme?: ColorSchemePreference;
    styles?: {
        backgroundColor?: string;
        fontFamily?: string;
    };
    filters?: SdkFilter[];
    contentOverrides?: LanguageMap;
    uiOverrides?: SdkUiOverrides;
    // Takes over "Explore from here" for saved charts. Without it, Explore
    // opens inside the embedded component with a back button.
    onExplore?: (options: { chart: SavedChart }) => void;
    onError?: SdkErrorHandler;
    onEvent?: LightdashEventHandler;
};

type DrillableProps = BaseProps & {
    /** Takes over "Drill into". Omit to open the drilled chart inline. */
    onDrillDown?: (options: { chart: CreateSavedChartVersion }) => void;
};

type DashboardProps = DrillableProps & {
    /** Viewer state from contentStateChanged. Read once on mount. */
    initialState?: DashboardInitialState;
    paletteUuid?: string;
    isEditMode?: boolean;
    onEditModeChange?: (isEditMode: boolean) => void;
    // Where "New chart" and "Save as new chart" save. Defaults to
    // ['dashboard']; list both to let the user choose.
    chartSaveDestinations?: ChartSaveDestination[];
    // Change it to refresh in place like the dashboard Refresh button: reloads
    // the saved dashboard and re-runs every tile query, e.g. on a timer.
    // Keeps the viewer's filters and active tab, unlike a remount.
    refreshKey?: number;
    // Change it to reload the saved dashboard and charts in place, e.g. after
    // an AI agent edit. Only tiles whose chart changed re-run.
    definitionRefreshKey?: number;
};

type DashboardBuilderProps = Omit<
    DashboardProps,
    'refreshKey' | 'definitionRefreshKey' | 'initialState' | 'onDrillDown'
> & {
    onDashboardReady?: (dashboard: EmbedDashboardType) => void;
};

type ChartProps = Omit<DrillableProps, 'filters'> & {
    id: string;
    isEditMode?: boolean;
};

type AiAgentProps = Omit<
    BaseProps,
    'contentOverrides' | 'uiOverrides' | 'filters' | 'onExplore'
> & {
    agentUuid: string;
    onThreadChange?: (options: { threadUuid: string }) => void;
    threadUuid?: string;
    // Applied to threads started here; an existing thread keeps its own
    binding?: AiThreadBinding;
    threadContext?: string;
    // Sent as the first message of a new thread; ignored with threadUuid
    initialPrompt?: string;
    // Keeps the agent on its thread: dashboard and chart links render static
    // and "Explore from here" is hidden
    disableNavigation?: boolean;
    // Beta: 'native' renders the agent in the host page instead of an iframe
    renderMode?: 'iframe' | 'native';
};

type MetricsCatalogProps = Omit<
    BaseProps,
    'contentOverrides' | 'uiOverrides' | 'filters' | 'onExplore'
> & {
    hiddenFilters?: MetricsCatalogFilter[];
};

const decodeJWT = (token: string) => {
    const splits = token.split('.');
    if (splits.length !== 3) {
        throw new Error('Invalid JWT token');
    }

    const [header, payload, signature] = splits;

    const decodedHeader = JSON.parse(atob(header));
    const decodedPayload = JSON.parse(atob(payload));

    return {
        header: decodedHeader,
        payload: decodedPayload,
        signature: signature,
    };
};

const persistInstanceUrl = (instanceUrl: string) => {
    if (!instanceUrl.endsWith('/')) {
        instanceUrl = `${instanceUrl}/`;
    }

    sessionStorage.setItem(
        LIGHTDASH_SDK_INSTANCE_URL_LOCAL_STORAGE_KEY,
        instanceUrl,
    );

    if (typeof __SDK_VERSION__ !== 'undefined') {
        setToInMemoryStorage(
            LIGHTDASH_SDK_VERSION_LOCAL_STORAGE_KEY,
            __SDK_VERSION__,
        );
    }
};

const useEmbedTokenContext = (
    instanceUrl: string,
    tokenOrTokenPromise: BaseProps['token'],
    onError?: SdkErrorHandler,
) => {
    const [tokenContext, setTokenContext] = useState<{
        token: string;
        projectUuid: string;
    } | null>(null);
    const onErrorRef = useRef(onError);
    onErrorRef.current = onError;

    useEffect(() => {
        // Flipped by cleanup on unmount and whenever the token prop changes,
        // so an older token promise resolving late cannot overwrite a newer one.
        let isCurrent = true;

        persistInstanceUrl(instanceUrl);

        Promise.resolve(tokenOrTokenPromise)
            .then((tokenToDecode) => {
                if (!isCurrent) {
                    return;
                }

                const { payload } = decodeJWT(tokenToDecode);

                if (
                    payload &&
                    'content' in payload &&
                    'projectUuid' in payload.content
                ) {
                    setTokenContext({
                        token: tokenToDecode,
                        projectUuid: payload.content.projectUuid,
                    });
                } else {
                    throw new Error('Error decoding token');
                }
            })
            .catch((error) => {
                console.error(error);
                if (isCurrent) {
                    onErrorRef.current?.(
                        toSdkError(error, {
                            fatal: true,
                            kind: 'invalid_token',
                        }),
                    );
                }
            });

        return () => {
            isCurrent = false;
        };
    }, [instanceUrl, tokenOrTokenPromise]);

    return tokenContext;
};

const getDashboardContainerStyles = (
    styles: DashboardProps['styles'],
    theme: DashboardProps['theme'],
) => ({
    width: '100%',
    height: '100%',
    position: 'relative' as const,
    overflow: 'auto',
    backgroundColor:
        styles?.backgroundColor ??
        (theme ? 'var(--mantine-color-body)' : undefined),
});

type EmbedExploreNavigation = {
    rootKey: string | undefined;
    // Derived chart (drill-down) opened in place
    exploreChart: EmbedExploreChart | undefined;
    // The root Explore's query as it was before its first drill-down
    restoredChart: EmbedExploreChart | undefined;
};

const getInitialNavigation = (
    rootKey: string | undefined,
): EmbedExploreNavigation => ({
    rootKey,
    exploreChart: undefined,
    restoredChart: undefined,
});

// Back leaves every inline drill-down at once and restores the root's query.
const useEmbedExploreNavigation = ({
    onExplore,
    onDrillDown,
    rootKey,
}: Pick<DrillableProps, 'onExplore' | 'onDrillDown'> & {
    rootKey?: string;
}) => {
    const [state, setState] = useState(() => getInitialNavigation(rootKey));
    // A new root chart from the host starts a fresh navigation
    const navigation =
        state.rootKey === rootKey ? state : getInitialNavigation(rootKey);
    if (navigation !== state) {
        setState(navigation);
    }

    const handleExplore = useCallback(
        ({ chart, sourceChart }: EmbedExploreOptions) => {
            if ('uuid' in chart && onExplore) {
                onExplore({ chart });
                return;
            }
            if (!('uuid' in chart) && onDrillDown) {
                onDrillDown({ chart });
                return;
            }
            setState((prev) => ({
                ...prev,
                exploreChart: chart,
                // Nested drill-downs keep the root's query
                restoredChart: prev.exploreChart
                    ? prev.restoredChart
                    : (sourceChart ?? prev.restoredChart),
            }));
        },
        [onExplore, onDrillDown],
    );

    const handleBackToDashboard = useCallback(
        () => setState((prev) => ({ ...prev, exploreChart: undefined })),
        [],
    );

    return {
        exploreChart: navigation.exploreChart,
        restoredChart: navigation.restoredChart,
        handleExplore,
        handleBackToDashboard,
    };
};

const getAiAgentPath = ({
    agentUuid,
    projectUuid,
    threadUuid,
}: {
    agentUuid: string;
    projectUuid: string;
    threadUuid?: string;
}) =>
    threadUuid
        ? `/embed/${projectUuid}/ai-agents/${agentUuid}/threads/${threadUuid}`
        : `/embed/${projectUuid}/ai-agents/${agentUuid}/threads`;

// An existing thread already has its first message
const getNewThreadPrompt = (
    initialPrompt: string | undefined,
    threadUuid: string | undefined,
) => (threadUuid ? undefined : initialPrompt?.trim() || undefined);

const getAiAgentEmbedUrl = ({
    agentUuid,
    disableNavigation,
    instanceUrl,
    projectUuid,
    targetOrigin,
    theme,
    followSystemTheme,
    initialPrompt,
    threadSetup,
    threadUuid,
    token,
}: {
    agentUuid: string;
    disableNavigation: boolean;
    instanceUrl: string;
    projectUuid: string;
    targetOrigin?: string;
    theme: ColorScheme | undefined;
    followSystemTheme: boolean;
    initialPrompt?: string;
    threadSetup: EmbedAiAgentThreadSetup | null;
    threadUuid?: string;
    token: string;
}) => {
    const normalizedInstanceUrl = instanceUrl.endsWith('/')
        ? instanceUrl
        : `${instanceUrl}/`;
    const path = getAiAgentPath({ agentUuid, projectUuid, threadUuid });
    const url = new URL(`.${path}`, normalizedInstanceUrl);

    if (theme) {
        url.searchParams.set('theme', theme);
    }
    if (followSystemTheme) {
        url.searchParams.set('followSystemTheme', 'true');
    }
    if (targetOrigin) {
        url.searchParams.set('targetOrigin', targetOrigin);
    }

    url.hash = buildEmbedHash(
        token,
        threadSetup,
        disableNavigation,
        initialPrompt,
    );
    return url.toString();
};

const AI_AGENT_THREAD_CHANGED_EVENT = 'lightdash:aiAgentThreadChanged';

type AiAgentThreadChangedMessage = {
    type: typeof AI_AGENT_THREAD_CHANGED_EVENT;
    payload: {
        agentUuid: string;
        projectUuid: string;
        threadUuid: string;
    };
};

const isAiAgentThreadChangedMessage = (
    data: unknown,
): data is AiAgentThreadChangedMessage =>
    typeof data === 'object' &&
    data !== null &&
    'type' in data &&
    data.type === AI_AGENT_THREAD_CHANGED_EVENT &&
    'payload' in data &&
    typeof data.payload === 'object' &&
    data.payload !== null &&
    'agentUuid' in data.payload &&
    typeof data.payload.agentUuid === 'string' &&
    'projectUuid' in data.payload &&
    typeof data.payload.projectUuid === 'string' &&
    'threadUuid' in data.payload &&
    typeof data.payload.threadUuid === 'string';

const toAiAgentContentEvent = (data: unknown): LightdashEvent | null => {
    if (
        typeof data !== 'object' ||
        data === null ||
        !('type' in data) ||
        !('payload' in data) ||
        typeof data.payload !== 'object' ||
        data.payload === null
    ) {
        return null;
    }
    const { type, payload } = data;
    if (
        !('action' in payload) ||
        (payload.action !== 'created' && payload.action !== 'updated')
    ) {
        return null;
    }
    if (
        type === `lightdash:${LightdashEventType.ChartSaved}` &&
        'chartUuid' in payload &&
        typeof payload.chartUuid === 'string'
    ) {
        return {
            type: LightdashEventType.ChartSaved,
            payload: { chartUuid: payload.chartUuid, action: payload.action },
        };
    }
    if (
        type === `lightdash:${LightdashEventType.DashboardSaved}` &&
        'dashboardUuid' in payload &&
        typeof payload.dashboardUuid === 'string'
    ) {
        return {
            type: LightdashEventType.DashboardSaved,
            payload: {
                dashboardUuid: payload.dashboardUuid,
                action: payload.action,
            },
        };
    }
    return null;
};

// Distinguishes this copy of the bundle from another one on the same page, so
// instance ids never collide.
const SDK_BUNDLE_ID = Math.random().toString(36).slice(2, 8);

const SdkProviders: FC<
    PropsWithChildren<{
        styles?: { backgroundColor?: string; fontFamily?: string };
        theme?: ColorSchemePreference;
        token: string;
        projectUuid?: string;
        // Starts the router here and leaves routing to the children
        initialEntry?: InitialEntry;
        onError?: SdkErrorHandler;
    }>
> = ({
    children,
    styles,
    theme,
    token,
    projectUuid,
    initialEntry,
    onError,
}) => {
    const colorSchemePreference = theme ?? 'light';
    const colorScheme = useResolvedColorScheme(colorSchemePreference);
    // Each SDK component sends its own token, so components with different
    // tokens can share a page. The ref picks up token rotation.
    const embedRef = useRef<InMemoryEmbed>({ token, projectUuid });
    embedRef.current = { token, projectUuid };
    const [lightdashApi] = useState(() =>
        createLightdashApi(() => embedRef.current),
    );
    const onErrorRef = useRef(onError);
    onErrorRef.current = onError;
    const [reportError] = useState(() =>
        createSdkErrorReporter(() => onErrorRef.current),
    );
    const rootRef = useRef<HTMLDivElement>(null);
    const getRootElement = useCallback(() => rootRef.current ?? undefined, []);
    // Each mounted component gets its own class for Mantine's CSS variables,
    // so two embeds with different fonts or themes on one page don't fight
    // over shared variables. The scope class stays shared: the build-time
    // scoped stylesheets key on it.
    const instanceId = `${SDK_BUNDLE_ID}-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
    const instanceClass = `lightdash-sdk-instance-${instanceId}`;
    // Body-level container for everything that portals out of the inline root
    // (dropdowns, modals, drag overlays), so it escapes the host's overflow and
    // stacking contexts while keeping the SDK's variables and colour scheme.
    // Mantine resolves a selector target in its layout effect, by which time
    // the container below is in the DOM, so no render round-trip.
    const portalId = `lightdash-sdk-portal-${instanceId}`;
    const fontFamily = styles?.fontFamily;
    // Only override the font when the consumer sets one: Mantine 8's CSS-vars
    // generator stringifies an explicit undefined into `font-family: undefined`.
    const themeOverride = useMemo<MantineThemeOverride>(
        () => ({
            ...(fontFamily
                ? {
                      fontFamily,
                      other: { tableFont: fontFamily, chartFont: fontFamily },
                  }
                : {}),
            components: {
                Portal: Portal.extend({
                    defaultProps: { target: `#${portalId}` },
                }),
            },
        }),
        [fontFamily, portalId],
    );
    const route =
        initialEntry ?? (projectUuid ? `/projects/${projectUuid}` : '/');
    const routedChildren =
        projectUuid && !initialEntry ? (
            <Routes>
                <Route
                    path="/projects/:projectUuid/*"
                    element={<>{children}</>}
                />
            </Routes>
        ) : (
            children
        );

    return (
        <>
            {createPortal(
                <div
                    id={portalId}
                    className={embedContractClass(
                        'ld-sdk-portal',
                        SDK_SCOPE_CLASS,
                        instanceClass,
                    )}
                    data-mantine-color-scheme={colorScheme}
                />,
                document.body,
            )}
            <LightdashApiContext.Provider value={lightdashApi}>
                <ReactQueryProvider
                    onError={(error, key) =>
                        reportError(toSdkRequestError(error, key))
                    }
                >
                    <MantineProvider
                        themeOverride={themeOverride}
                        notificationsLimit={0}
                        forceColorScheme={colorSchemePreference}
                        cssVariablesSelector={`.${instanceClass}`}
                        getRootElement={getRootElement}
                        syncBodyColorMode={false}
                    >
                        <div
                            ref={rootRef}
                            className={embedContractClass(
                                'ld-sdk-root',
                                SDK_SCOPE_CLASS,
                                instanceClass,
                            )}
                        >
                            <PortalTargetContext.Provider
                                value={`#${portalId}`}
                            >
                                <ModalsProvider>
                                    <AppProvider>
                                        <FullscreenProvider enabled={false}>
                                            <ThirdPartyServicesProvider
                                                enabled={false}
                                            >
                                                <ErrorBoundary
                                                    wrapper={{ mt: '4xl' }}
                                                    onError={(error) =>
                                                        reportError(
                                                            toSdkError(error, {
                                                                fatal: true,
                                                                kind: 'render',
                                                            }),
                                                        )
                                                    }
                                                >
                                                    <MemoryRouter
                                                        initialEntries={[route]}
                                                    >
                                                        <TrackingProvider
                                                            enabled={true}
                                                        >
                                                            <AbilityProvider>
                                                                <ChartColorMappingContextProvider>
                                                                    <ActiveJobProvider>
                                                                        {
                                                                            routedChildren
                                                                        }
                                                                    </ActiveJobProvider>
                                                                </ChartColorMappingContextProvider>
                                                            </AbilityProvider>
                                                        </TrackingProvider>
                                                    </MemoryRouter>
                                                </ErrorBoundary>
                                            </ThirdPartyServicesProvider>
                                        </FullscreenProvider>
                                    </AppProvider>
                                </ModalsProvider>
                            </PortalTargetContext.Provider>
                        </div>
                    </MantineProvider>
                </ReactQueryProvider>
            </LightdashApiContext.Provider>
        </>
    );
};

const Dashboard: FC<DashboardProps> = ({
    token: tokenOrTokenPromise,
    instanceUrl,
    styles,
    theme,
    filters,
    initialState,
    contentOverrides,
    uiOverrides,
    onExplore,
    onDrillDown,
    onError,
    onEvent,
    paletteUuid,
    isEditMode,
    onEditModeChange,
    chartSaveDestinations,
    refreshKey,
    definitionRefreshKey,
}) => {
    const [mountState] = useState(initialState);
    const tokenContext = useEmbedTokenContext(
        instanceUrl,
        tokenOrTokenPromise,
        onError,
    );
    const { exploreChart, handleExplore, handleBackToDashboard } =
        useEmbedExploreNavigation({ onExplore, onDrillDown });

    if (!tokenContext) {
        return null;
    }

    return (
        <SdkProviders
            token={tokenContext.token}
            projectUuid={tokenContext.projectUuid}
            styles={styles}
            theme={theme}
            onError={onError}
        >
            <EmbedProvider
                embedToken={tokenContext.token}
                projectUuid={tokenContext.projectUuid}
                onEvent={onEvent}
                filters={filters}
                paletteUuid={paletteUuid}
                contentOverrides={contentOverrides}
                uiOverrides={uiOverrides}
                onExplore={handleExplore}
                onBackToDashboard={handleBackToDashboard}
            >
                {exploreChart && (
                    <EmbedExplore
                        exploreId={exploreChart.tableName}
                        savedChart={exploreChart}
                        containerStyles={getDashboardContainerStyles(
                            styles,
                            theme,
                        )}
                    />
                )}
                <EmbedDashboard
                    initialState={mountState}
                    isExploring={!!exploreChart}
                    containerStyles={getDashboardContainerStyles(styles, theme)}
                    isEditMode={isEditMode}
                    onEditModeChange={onEditModeChange}
                    chartSaveDestinations={chartSaveDestinations}
                    refreshKey={refreshKey}
                    definitionRefreshKey={definitionRefreshKey}
                />
            </EmbedProvider>
        </SdkProviders>
    );
};

const dashboardBuilderCreatePromises = new Map<
    string,
    Promise<EmbedDashboardType>
>();

const DashboardBuilderContent: FC<{
    containerStyles?: React.CSSProperties;
    isEditMode?: boolean;
    onEditModeChange?: (isEditMode: boolean) => void;
    onDashboardReady?: (dashboard: EmbedDashboardType) => void;
    chartSaveDestinations?: ChartSaveDestination[];
}> = ({
    containerStyles,
    isEditMode,
    onEditModeChange,
    onDashboardReady,
    chartSaveDestinations,
}) => {
    const { content, embedToken, projectUuid, writeActions } = useEmbed();
    const defaultWriteSpaceUuid = getEmbedDefaultWriteSpaceUuid(writeActions);
    const [dashboard, setDashboard] = useState<EmbedDashboardType>();
    const [createDashboardError, setCreateDashboardError] = useState<
        string | null
    >(null);
    const hasCreatedDashboard = useRef(false);
    const { mutateAsync: createDashboard } = useCreateMutation(
        projectUuid,
        false,
        { showToastOnSuccess: false },
    );

    useEffect(() => {
        if (
            hasCreatedDashboard.current ||
            dashboard ||
            !embedToken ||
            !projectUuid ||
            !defaultWriteSpaceUuid
        )
            return;

        hasCreatedDashboard.current = true;
        setCreateDashboardError(null);

        const createKey = `${projectUuid}:${defaultWriteSpaceUuid}:${
            content?.type === 'dashboard' && 'dashboardUuid' in content
                ? content.dashboardUuid
                : ''
        }`;
        const createPromise =
            dashboardBuilderCreatePromises.get(createKey) ??
            createDashboard({
                name: 'Untitled dashboard',
                description: '',
                spaceUuid: defaultWriteSpaceUuid,
                tiles: [],
                tabs: [],
            }).then(
                (createdDashboard) => createdDashboard as EmbedDashboardType,
            );

        dashboardBuilderCreatePromises.set(createKey, createPromise);

        createPromise
            .then((createdDashboard) => setDashboard(createdDashboard))
            .catch((error) => {
                console.error(error);
                setCreateDashboardError(getErrorMessage(error));
                hasCreatedDashboard.current = false;
            })
            .finally(() => {
                dashboardBuilderCreatePromises.delete(createKey);
            });
    }, [
        createDashboard,
        content,
        dashboard,
        embedToken,
        projectUuid,
        defaultWriteSpaceUuid,
    ]);

    useEffect(() => {
        if (dashboard) {
            onDashboardReady?.(dashboard);
        }
    }, [dashboard, onDashboardReady]);

    if (createDashboardError) {
        return (
            <SuboptimalState
                title="Unable to create dashboard"
                description={createDashboardError}
            />
        );
    }

    if (!dashboard) {
        return null;
    }

    return (
        <EmbedDashboard
            initialDashboard={dashboard}
            containerStyles={containerStyles}
            isEditMode={isEditMode}
            onEditModeChange={onEditModeChange}
            chartSaveDestinations={chartSaveDestinations}
        />
    );
};

const DashboardBuilder: FC<DashboardBuilderProps> = ({
    token: tokenOrTokenPromise,
    instanceUrl,
    styles,
    theme,
    filters,
    contentOverrides,
    uiOverrides,
    onExplore,
    onError,
    onEvent,
    paletteUuid,
    isEditMode,
    onEditModeChange,
    onDashboardReady,
    chartSaveDestinations,
}) => {
    const tokenContext = useEmbedTokenContext(
        instanceUrl,
        tokenOrTokenPromise,
        onError,
    );
    const { exploreChart, handleExplore, handleBackToDashboard } =
        useEmbedExploreNavigation({ onExplore });

    if (!tokenContext) {
        return null;
    }

    return (
        <SdkProviders
            token={tokenContext.token}
            projectUuid={tokenContext.projectUuid}
            styles={styles}
            theme={theme}
            onError={onError}
        >
            <EmbedProvider
                embedToken={tokenContext.token}
                projectUuid={tokenContext.projectUuid}
                onEvent={onEvent}
                filters={filters}
                paletteUuid={paletteUuid}
                contentOverrides={contentOverrides}
                uiOverrides={uiOverrides}
                onExplore={handleExplore}
                onBackToDashboard={handleBackToDashboard}
            >
                {exploreChart ? (
                    <EmbedExplore
                        exploreId={exploreChart.tableName}
                        savedChart={exploreChart}
                        containerStyles={getDashboardContainerStyles(
                            styles,
                            theme,
                        )}
                    />
                ) : (
                    <DashboardBuilderContent
                        containerStyles={getDashboardContainerStyles(
                            styles,
                            theme,
                        )}
                        isEditMode={isEditMode}
                        onEditModeChange={onEditModeChange}
                        onDashboardReady={onDashboardReady}
                        chartSaveDestinations={chartSaveDestinations}
                    />
                )}
            </EmbedProvider>
        </SdkProviders>
    );
};

const Explore: FC<
    BaseProps & { exploreId: string; savedChart: EmbedExploreChart }
> = ({
    token: tokenOrTokenPromise,
    instanceUrl,
    styles,
    theme,
    filters,
    contentOverrides,
    uiOverrides,
    onExplore,
    onError,
    onEvent,
    exploreId,
    savedChart,
}) => {
    const tokenContext = useEmbedTokenContext(
        instanceUrl,
        tokenOrTokenPromise,
        onError,
    );
    const rootKey = useEmbedExploreKey({
        exploreId,
        savedChart,
        allowChartUpdate: undefined,
    });
    const {
        exploreChart,
        restoredChart,
        handleExplore,
        handleBackToDashboard,
    } = useEmbedExploreNavigation({ onExplore, rootKey });
    const currentChart = exploreChart ?? restoredChart;

    if (!tokenContext) {
        return null;
    }

    return (
        <SdkProviders
            token={tokenContext.token}
            projectUuid={tokenContext.projectUuid}
            styles={styles}
            theme={theme}
            onError={onError}
        >
            <EmbedProvider
                embedToken={tokenContext.token}
                projectUuid={tokenContext.projectUuid}
                onEvent={onEvent}
                filters={filters}
                contentOverrides={contentOverrides}
                uiOverrides={uiOverrides}
                onExplore={handleExplore}
                onBackToDashboard={
                    exploreChart ? handleBackToDashboard : undefined
                }
                backDestination="explore"
            >
                <EmbedExplore
                    exploreId={currentChart?.tableName ?? exploreId}
                    savedChart={currentChart ?? savedChart}
                    runQueryOnLoad={
                        exploreChart === undefined &&
                        restoredChart !== undefined
                    }
                    containerStyles={{
                        width: '100%',
                        height: '100%',
                        position: 'relative',
                        overflow: 'auto',
                        backgroundColor:
                            styles?.backgroundColor ??
                            (theme ? 'var(--mantine-color-body)' : undefined),
                    }}
                />
            </EmbedProvider>
        </SdkProviders>
    );
};

const EditableChartContent: FC<{
    containerStyles: React.CSSProperties;
    isEditMode: boolean;
}> = ({ containerStyles, isEditMode }) => {
    const { embedWriteContext } = useEmbed();
    const account = useAccount();

    if (account.isLoading) {
        return null;
    }

    if (embedWriteContext?.canUpdateSavedChart === true) {
        return (
            <EmbedExplore
                containerStyles={containerStyles}
                allowChartUpdate
                isEditMode={isEditMode}
                chartView
            />
        );
    }

    if (isEditMode) {
        return (
            <SuboptimalState
                title="Unable to edit chart"
                description="The embed write actor does not have permission to update this chart in the configured write space."
            />
        );
    }

    return <EmbedChart containerStyles={containerStyles} />;
};

const ChartContent: FC<{
    containerStyles: React.CSSProperties;
    isEditMode?: boolean;
}> = ({ containerStyles, isEditMode }) => {
    // Omitting isEditMode preserves the legacy Chart renderer exactly. Passing
    // an explicit boolean opts into the mounted view/edit explorer surface.
    if (isEditMode === undefined) {
        return <EmbedChart containerStyles={containerStyles} />;
    }

    return (
        <EditableChartContent
            containerStyles={containerStyles}
            isEditMode={isEditMode}
        />
    );
};

const Chart: FC<ChartProps> = ({
    token: tokenOrTokenPromise,
    instanceUrl,
    styles,
    theme,
    contentOverrides,
    uiOverrides,
    onExplore,
    onDrillDown,
    onError,
    onEvent,
    id,
    isEditMode,
}) => {
    const tokenContext = useEmbedTokenContext(
        instanceUrl,
        tokenOrTokenPromise,
        onError,
    );
    const { exploreChart, handleExplore, handleBackToDashboard } =
        useEmbedExploreNavigation({ onExplore, onDrillDown });

    if (!tokenContext) {
        return null;
    }

    const containerStyles = {
        width: '100%',
        height: '100%',
        position: 'relative' as const,
        overflow: 'auto',
        backgroundColor:
            styles?.backgroundColor ??
            (theme ? 'var(--mantine-color-body)' : undefined),
    };

    return (
        <SdkProviders
            token={tokenContext.token}
            projectUuid={tokenContext.projectUuid}
            styles={styles}
            theme={theme}
            onError={onError}
        >
            <EmbedProvider
                embedToken={tokenContext.token}
                projectUuid={tokenContext.projectUuid}
                onEvent={onEvent}
                contentOverrides={contentOverrides}
                uiOverrides={uiOverrides}
                savedQueryUuid={id}
                onExplore={handleExplore}
                onBackToDashboard={
                    exploreChart ? handleBackToDashboard : undefined
                }
            >
                {exploreChart ? (
                    <EmbedExplore
                        exploreId={exploreChart.tableName}
                        savedChart={exploreChart}
                        containerStyles={containerStyles}
                    />
                ) : (
                    <ChartContent
                        containerStyles={containerStyles}
                        isEditMode={isEditMode}
                    />
                )}
            </EmbedProvider>
        </SdkProviders>
    );
};

const IframeAiAgent: FC<Omit<AiAgentProps, 'renderMode'>> = ({
    agentUuid,
    binding,
    disableNavigation = false,
    initialPrompt,
    instanceUrl,
    onError,
    onEvent,
    onThreadChange,
    styles,
    theme,
    threadContext,
    threadUuid,
    token: tokenOrTokenPromise,
}) => {
    const tokenContext = useEmbedTokenContext(
        instanceUrl,
        tokenOrTokenPromise,
        onError,
    );
    const instanceOrigin = new URL(instanceUrl).origin;
    const targetOrigin =
        typeof window !== 'undefined' && (onThreadChange || onEvent)
            ? window.location.origin
            : undefined;

    const resolvedTheme = useResolvedColorScheme(theme ?? 'light');
    // Re-resolved only when the prop changes: a changing src reloads the
    // iframe, and the instance follows later OS changes itself via
    // `followSystemTheme`.
    const [themeSnapshot, setThemeSnapshot] = useState({
        theme,
        resolvedTheme,
    });
    if (themeSnapshot.theme !== theme) {
        setThemeSnapshot({ theme, resolvedTheme });
    }
    const iframeTheme: ColorScheme | undefined =
        theme === undefined ? undefined : themeSnapshot.resolvedTheme;
    useEffect(() => {
        if (!tokenContext || !onEvent) {
            return undefined;
        }

        const handleMessage = (event: MessageEvent) => {
            if (event.origin !== instanceOrigin) {
                return;
            }
            const contentEvent = toAiAgentContentEvent(event.data);
            if (contentEvent) {
                onEvent(contentEvent);
            }
        };

        window.addEventListener('message', handleMessage);
        return () => window.removeEventListener('message', handleMessage);
    }, [instanceOrigin, onEvent, tokenContext]);

    useEffect(() => {
        if (!tokenContext || !onThreadChange) {
            return undefined;
        }

        const handleMessage = (event: MessageEvent) => {
            if (event.origin !== instanceOrigin) {
                return;
            }
            if (!isAiAgentThreadChangedMessage(event.data)) {
                return;
            }
            if (
                event.data.payload.projectUuid !== tokenContext.projectUuid ||
                event.data.payload.agentUuid !== agentUuid
            ) {
                return;
            }

            onThreadChange({ threadUuid: event.data.payload.threadUuid });
        };

        window.addEventListener('message', handleMessage);
        return () => window.removeEventListener('message', handleMessage);
    }, [agentUuid, instanceOrigin, onThreadChange, tokenContext]);

    const threadSetup = getEmbedAiAgentThreadSetup({ binding, threadContext });
    const newThreadPrompt = getNewThreadPrompt(initialPrompt, threadUuid);
    const embedUrlOptions = tokenContext
        ? {
              agentUuid,
              disableNavigation,
              instanceUrl,
              projectUuid: tokenContext.projectUuid,
              targetOrigin,
              theme: iframeTheme,
              followSystemTheme: theme === 'system',
              threadSetup,
              threadUuid,
              token: tokenContext.token,
          }
        : null;
    const baseUrl = embedUrlOptions
        ? getAiAgentEmbedUrl(embedUrlOptions)
        : null;
    // The iframe keeps the prompt it loaded with: clearing the prop must not
    // change src or key, or the viewer loses their thread
    const [loaded, setLoaded] = useState({
        baseUrl,
        seenPrompt: newThreadPrompt,
        prompt: newThreadPrompt,
        generation: 0,
    });
    let current = loaded;
    if (baseUrl !== loaded.baseUrl) {
        current = {
            ...loaded,
            baseUrl,
            seenPrompt: newThreadPrompt,
            prompt: newThreadPrompt,
        };
    } else if (newThreadPrompt !== loaded.seenPrompt) {
        current = newThreadPrompt
            ? {
                  ...loaded,
                  seenPrompt: newThreadPrompt,
                  prompt: newThreadPrompt,
                  generation: loaded.generation + 1,
              }
            : { ...loaded, seenPrompt: undefined };
    }
    if (current !== loaded) {
        setLoaded(current);
    }

    if (!embedUrlOptions) {
        return null;
    }

    return (
        <iframe
            // A hash-only src change doesn't reload the embed, so remount it
            key={`${buildEmbedHash('', threadSetup, disableNavigation)}:${current.generation}`}
            title="AI agent"
            src={getAiAgentEmbedUrl({
                ...embedUrlOptions,
                initialPrompt: current.prompt,
            })}
            style={{
                width: '100%',
                height: '100%',
                border: 0,
                backgroundColor:
                    styles?.backgroundColor ??
                    (theme ? 'var(--mantine-color-body)' : undefined),
            }}
        />
    );
};

// Follows threadUuid/agentUuid prop changes from the host
const AiAgentRouteSync: FC<{
    path: string;
    hasThread: boolean;
    initialPrompt: string | undefined;
}> = ({ path, hasThread, initialPrompt }) => {
    const navigate = useNavigate();
    const { pathname } = useLocation();
    const pathnameRef = useRef(pathname);
    pathnameRef.current = pathname;
    const lastPathRef = useRef(path);
    const lastPromptRef = useRef(initialPrompt);

    useEffect(() => {
        const pathChanged = lastPathRef.current !== path;
        const promptChanged = lastPromptRef.current !== initialPrompt;
        lastPathRef.current = path;
        lastPromptRef.current = initialPrompt;
        // A new prompt always starts a new thread, even from an open one
        if (initialPrompt && (pathChanged || promptChanged)) {
            void navigate(path, {
                state: { autoSubmitPrompt: initialPrompt },
            });
            return;
        }
        if (!pathChanged) return;
        const current = pathnameRef.current;
        // A thread path also matches its message subroutes; the new-thread
        // path is a prefix of every thread, so it must match exactly
        const isOnPath =
            current === path || (hasThread && current.startsWith(`${path}/`));
        if (isOnPath) return;
        void navigate(path);
    }, [navigate, path, hasThread, initialPrompt]);

    return null;
};

const NativeAiAgentLayout: FC<{
    agentUuid: string;
    disableNavigation: boolean;
    embedToken: string;
    threadSetup: EmbedAiAgentThreadSetup | null;
    hasThread: boolean;
    initialPrompt: string | undefined;
    onEvent: AiAgentProps['onEvent'];
    onThreadChange: AiAgentProps['onThreadChange'];
    path: string;
    projectUuid: string;
}> = ({
    agentUuid,
    disableNavigation,
    embedToken,
    hasThread,
    initialPrompt,
    onEvent,
    onThreadChange,
    path,
    projectUuid,
    threadSetup,
}) => {
    const {
        savedChart,
        customSqlProvenanceChartUuid,
        handleExplore,
        handleBackToDashboard,
    } = useEmbedRouteNavigation(projectUuid);
    const onThreadChangeRef = useRef(onThreadChange);
    onThreadChangeRef.current = onThreadChange;
    const handleThreadChange = useCallback(
        (change: EmbedAiAgentThreadChange) => {
            if (
                change.agentUuid !== agentUuid ||
                change.projectUuid !== projectUuid
            ) {
                return;
            }
            onThreadChangeRef.current?.({ threadUuid: change.threadUuid });
        },
        [agentUuid, projectUuid],
    );

    return (
        <EmbedProvider
            embedToken={embedToken}
            projectUuid={projectUuid}
            savedChart={savedChart}
            customSqlProvenanceChartUuid={customSqlProvenanceChartUuid}
            onExplore={handleExplore}
            onBackToDashboard={handleBackToDashboard}
            onEvent={onEvent}
            onAiAgentThreadChange={handleThreadChange}
            aiAgentThreadSetup={threadSetup}
            aiAgentNavigationDisabled={disableNavigation}
        >
            <AiAgentsCoreProvider>
                <AiAgentRouteSync
                    path={path}
                    hasThread={hasThread}
                    initialPrompt={initialPrompt}
                />
                <Outlet />
            </AiAgentsCoreProvider>
        </EmbedProvider>
    );
};

const toStableThreadBinding = (
    dashboardUuid: string | undefined,
    chartUuid: string | undefined,
): AiThreadBinding | undefined => {
    if (dashboardUuid) return { type: 'dashboard', dashboardUuid };
    if (chartUuid) return { type: 'chart', chartUuid };
    return undefined;
};

const NativeAiAgent: FC<Omit<AiAgentProps, 'renderMode'>> = ({
    agentUuid,
    binding,
    disableNavigation = false,
    initialPrompt,
    instanceUrl,
    onError,
    onEvent,
    onThreadChange,
    styles,
    theme,
    threadContext,
    threadUuid,
    token: tokenOrTokenPromise,
}) => {
    const tokenContext = useEmbedTokenContext(
        instanceUrl,
        tokenOrTokenPromise,
        onError,
    );
    const boundDashboardUuid =
        binding?.type === 'dashboard' ? binding.dashboardUuid : undefined;
    const boundChartUuid =
        binding?.type === 'chart' ? binding.chartUuid : undefined;
    // Hosts often pass a new binding object each render
    const threadSetup = useMemo(
        () =>
            getEmbedAiAgentThreadSetup({
                binding: toStableThreadBinding(
                    boundDashboardUuid,
                    boundChartUuid,
                ),
                threadContext,
            }),
        [boundDashboardUuid, boundChartUuid, threadContext],
    );
    const { ref: containerRef, width: containerWidth } = useElementSize();

    if (!tokenContext) {
        return null;
    }

    const path = getAiAgentPath({
        agentUuid,
        projectUuid: tokenContext.projectUuid,
        threadUuid,
    });
    const newThreadPrompt = getNewThreadPrompt(initialPrompt, threadUuid);

    return (
        <div
            ref={containerRef}
            style={{
                ...getDashboardContainerStyles(styles, theme),
                overflow: 'hidden',
            }}
        >
            <AgentContainerWidthContext.Provider
                value={containerWidth > 0 ? containerWidth : null}
            >
                <SdkProviders
                    token={tokenContext.token}
                    projectUuid={tokenContext.projectUuid}
                    initialEntry={
                        newThreadPrompt
                            ? {
                                  pathname: path,
                                  state: { autoSubmitPrompt: newThreadPrompt },
                              }
                            : path
                    }
                    styles={styles}
                    theme={theme}
                    onError={onError}
                >
                    <Routes>
                        <Route
                            path="/embed/:projectUuid"
                            element={
                                <NativeAiAgentLayout
                                    agentUuid={agentUuid}
                                    disableNavigation={disableNavigation}
                                    embedToken={tokenContext.token}
                                    hasThread={threadUuid !== undefined}
                                    initialPrompt={newThreadPrompt}
                                    onEvent={onEvent}
                                    onThreadChange={onThreadChange}
                                    path={path}
                                    projectUuid={tokenContext.projectUuid}
                                    threadSetup={threadSetup}
                                />
                            }
                        >
                            <Route
                                path="explore/:exploreId"
                                element={<EmbedExplore />}
                            />
                            <Route
                                path="ai-agents/:agentUuid/dashboards/:agentDashboardUuid"
                                element={<EmbedAiAgentDashboard />}
                            >
                                <Route path="tabs/:tabUuid" />
                            </Route>
                            <Route
                                path="ai-agents/not-authorized"
                                element={<AiAgentsNotAuthorizedPage />}
                            />
                            <Route
                                path="ai-agents/:agentUuid"
                                element={<AgentPage />}
                            >
                                <Route
                                    index
                                    element={<Navigate to="threads" replace />}
                                />
                                <Route path="threads">
                                    <Route
                                        index
                                        element={<AiAgentNewThreadPage />}
                                    />
                                    <Route
                                        path=":threadUuid/messages/:promptUuid/debug"
                                        element={<AgentThreadPage debug />}
                                    />
                                    <Route
                                        path=":threadUuid/messages/:promptUuid"
                                        element={<AgentThreadPage />}
                                    />
                                    <Route
                                        path=":threadUuid"
                                        element={<AgentThreadPage />}
                                    />
                                </Route>
                            </Route>
                        </Route>
                    </Routes>
                </SdkProviders>
            </AgentContainerWidthContext.Provider>
        </div>
    );
};

const AiAgent: FC<AiAgentProps> = ({ renderMode = 'iframe', ...props }) => {
    switch (renderMode) {
        case 'iframe':
            return <IframeAiAgent {...props} />;
        case 'native':
            return <NativeAiAgent {...props} />;
        default:
            return assertUnreachable(
                renderMode,
                'Unknown AI agent render mode',
            );
    }
};

const MetricsCatalog: FC<MetricsCatalogProps> = ({
    instanceUrl,
    styles,
    theme,
    token: tokenOrTokenPromise,
    hiddenFilters,
    onError,
    onEvent,
}) => {
    const tokenContext = useEmbedTokenContext(
        instanceUrl,
        tokenOrTokenPromise,
        onError,
    );
    const [exploreChart, setExploreChart] = useState<EmbedExploreChart>();

    if (!tokenContext) {
        return null;
    }

    return (
        <SdkProviders
            token={tokenContext.token}
            projectUuid={tokenContext.projectUuid}
            styles={styles}
            theme={theme}
            onError={onError}
        >
            <EmbedProvider
                embedToken={tokenContext.token}
                projectUuid={tokenContext.projectUuid}
                onEvent={onEvent}
                onExplore={({ chart }) => setExploreChart(chart)}
                onBackToDashboard={() => setExploreChart(undefined)}
            >
                {exploreChart ? (
                    <EmbedExplore
                        exploreId={exploreChart.tableName}
                        savedChart={exploreChart}
                        containerStyles={getDashboardContainerStyles(
                            styles,
                            theme,
                        )}
                    />
                ) : (
                    <div
                        style={{
                            ...getDashboardContainerStyles(styles, theme),
                            overflow: 'hidden',
                        }}
                    >
                        <MetricsCatalogPage hiddenFilters={hiddenFilters} />
                    </div>
                )}
            </EmbedProvider>
        </SdkProviders>
    );
};

const Lightdash = {
    AiAgent,
    Dashboard,
    DashboardBuilder,
    MetricsCatalog,
    Explore,
    Chart,
    FilterOperator,
    createLightdashApiClient,
    useLightdashAiAgentThreads,
    useLightdashContent,
};

// ts-unused-exports:disable-next-line
export {
    AiAgent,
    Chart,
    Dashboard,
    DashboardBuilder,
    Explore,
    MetricsCatalog,
    FilterOperator,
    createLightdashApiClient,
    useLightdashAiAgentThreads,
    useLightdashContent,
};
export type {
    AiThreadBinding,
    ChartSaveDestination,
    MetricsCatalogFilter,
    LightdashEvent,
    LightdashEventHandler,
    AppEventPayload,
    ContentStateChangedPayload,
    DashboardContentState,
    DashboardInitialState,
    ChartContentState,
    ChartExportRequest,
    ExploreContentState,
    SdkError,
    SdkErrorKind,
    SdkUiOverrides,
    UiStringKey,
    LightdashAiAgentThread,
    LightdashAiAgentThreadResults,
    LightdashApiClientConfig,
    LightdashContentItem,
    LightdashContentResults,
    LightdashSdkApiAuth,
    ListAiAgentThreadsOptions,
    ListContentOptions,
};
// ts-unused-exports:disable-next-line
export default Lightdash;
