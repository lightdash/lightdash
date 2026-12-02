/**
 * /projects/:projectUuid/semantic-layer/*, listed under Browse. Everyone in
 * the project opens it; what they see is what the backend returns for them,
 * and what they can change follows their role (see permissions.ts). The rest
 * of the path is the page you are on; see urls.ts.
 */
import { useCallback, useMemo, useState, type FC } from 'react';
import {
    Navigate,
    useLocation,
    useNavigate,
    useParams,
    useSearchParams,
} from 'react-router';
import ErrorState from '../../components/common/ErrorState';
import Page from '../../components/common/Page/Page';
import ForbiddenPanel from '../../components/ForbiddenPanel';
import { usePrefetchStudioAgent } from '../../ee/features/aiCopilot/components/SemanticStudioAgent/useSemanticStudioChat';
import {
    ChatOwnEndpointsContext,
    getStudioChatApiBase,
} from '../../ee/features/aiCopilot/hooks/chatEndpoints';
import { useProject } from '../../hooks/useProject';
import useApp from '../../providers/App/useApp';
import { useExternalConnections } from '../externalConnections/hooks/useExternalConnections';
import { useLiveSourcesAvailability } from '../externalConnections/hooks/useLiveSourcesAvailability';
import { useExternalSources } from '../externalSources/hooks/useExternalSources';
import { AgentLensContext } from './exposure';
import {
    canListLiveSources,
    canOpenProjectSettings,
    canOpenSemanticStudio,
    getStudioPermissions,
    type StudioPermissions,
} from './permissions';
import { buildRealProject } from './realProject';
import { StudioPageSkeleton } from './StudioPageSkeleton';
import {
    getSemanticStudioSourceUrl,
    getSemanticStudioUrl,
    parseSemanticStudioPath,
    type StudioRoute,
} from './urls';
import { useExposureSettings } from './useExposureSettings';
import {
    keepsSemanticLayerDraft,
    useSemanticLayerDraft,
    useSemanticLayerStatus,
} from './useSemanticLayerModel';
import {
    foldDraftExplores,
    usePublishedExplores,
    useStudioExplores,
    StudioCheckoutProvider,
    useStudioCheckoutState,
} from './useStudioCheckout';
import { WorkbenchView } from './WorkbenchView';

// Viewing as an agent is a filter, so nothing can be changed while it is on
const READ_ONLY: StudioPermissions = {
    modelled: false,
    sqlViews: false,
    files: false,
    live: false,
};

const SemanticStudioPage: FC = () => {
    const { projectUuid } = useParams<{ projectUuid: string }>();
    const [searchParams] = useSearchParams();
    const { pathname } = useLocation();
    const navigate = useNavigate();
    const route = useMemo(() => parseSemanticStudioPath(pathname), [pathname]);
    const onNavigate = useCallback(
        (next: StudioRoute, options?: { replace?: boolean }) => {
            if (!projectUuid) return;
            void navigate(getSemanticStudioUrl(projectUuid, next), options);
        },
        [navigate, projectUuid],
    );
    const { user } = useApp();
    const liveSources = useLiveSourcesAvailability();
    const {
        data: project,
        isInitialLoading: isProjectLoading,
        error: projectError,
    } = useProject(projectUuid);
    // A draft kept in the app is laid over the published list, which is then the same on and off the draft.
    const status = useSemanticLayerStatus(projectUuid ?? '');
    const readsPublished = !!status?.enabled && keepsSemanticLayerDraft(status);
    // Every model, shown in Explore or not; Studio applies the table selection itself
    const viewExplores = useStudioExplores(
        projectUuid,
        !!projectUuid && !readsPublished,
    );
    const publishedExplores = usePublishedExplores(projectUuid, readsPublished);
    const explores = {
        data: readsPublished
            ? (publishedExplores.data ?? viewExplores.data)
            : viewExplores.data,
        isInitialLoading:
            viewExplores.isInitialLoading ||
            (publishedExplores.isInitialLoading && !viewExplores.data),
        error: readsPublished ? publishedExplores.error : viewExplores.error,
    };
    const exposure = useExposureSettings(projectUuid ?? '');
    const [lensAgentUuid, setLensAgentUuid] = useState<string | null>(null);
    const agentLens = useMemo(
        () => ({ agentUuid: lensAgentUuid, setAgentUuid: setLensAgentUuid }),
        [lensAgentUuid],
    );
    const ability = user.data?.ability;
    const organizationUuid = user.data?.organizationUuid;
    const isLiveSourcesEnabled = liveSources.isAvailable;
    // A kind that is unavailable can't be added or managed, matching
    // project settings.
    const permissions = useMemo((): StudioPermissions | null => {
        if (!ability || !organizationUuid || !projectUuid) return null;
        const granted = getStudioPermissions(
            ability,
            organizationUuid,
            projectUuid,
        );
        return {
            ...granted,
            live: granted.live && isLiveSourcesEnabled,
        };
    }, [ability, organizationUuid, projectUuid, isLiveSourcesEnabled]);
    const canOpen =
        !!ability &&
        !!organizationUuid &&
        !!projectUuid &&
        canOpenSemanticStudio(ability, organizationUuid, projectUuid);
    const canOpenSettings =
        !!ability &&
        !!organizationUuid &&
        !!projectUuid &&
        canOpenProjectSettings(ability, organizationUuid, projectUuid);
    // Names for the external and live explores, asked only of people the
    // backend answers; without them those explores still show, under their
    // own names.
    const externalSources = useExternalSources(
        permissions?.files ? projectUuid : undefined,
    );
    const liveConnections = useExternalConnections(
        isLiveSourcesEnabled &&
            ability &&
            organizationUuid &&
            projectUuid &&
            canListLiveSources(ability, organizationUuid, projectUuid)
            ? projectUuid
            : undefined,
    );

    // Asked for now, so the change and its chat load alongside the explores and not after them.
    const checkout = useStudioCheckoutState(projectUuid ?? '');
    // A draft just read as empty has nothing to lay over the list, even while the checkout still holds it.
    // WorkbenchView's marks follow the checkout itself.
    const ownDraft = useSemanticLayerDraft(projectUuid ?? '', !!projectUuid);
    const isDraftGone =
        ownDraft.data?.changes.length === 0 && !ownDraft.isFetching;
    const listedDraft = isDraftGone ? null : (checkout.shown?.draft ?? null);
    const studioAgentUuid = usePrefetchStudioAgent(projectUuid);
    const chatEndpoints = useMemo(
        () => ({
            apiBase: getStudioChatApiBase(projectUuid ?? ''),
            ownAgentUuid: studioAgentUuid,
        }),
        [projectUuid, studioAgentUuid],
    );

    const realProject = useMemo(
        () =>
            project && explores.data && exposure.tablesConfiguration
                ? buildRealProject({
                      project,
                      explores: foldDraftExplores(explores.data, listedDraft),
                      externalSources: externalSources.data ?? [],
                      liveConnections: liveConnections.data ?? [],
                      tablesConfiguration: exposure.tablesConfiguration,
                      agents: exposure.agents,
                      draftedModels: (listedDraft?.models ?? []).map(
                          ({ model }) => model,
                      ),
                  })
                : null,
        [
            project,
            explores.data,
            listedDraft,
            externalSources.data,
            liveConnections.data,
            exposure.tablesConfiguration,
            exposure.agents,
        ],
    );

    if (
        liveSources.isLoading ||
        isProjectLoading ||
        explores.isInitialLoading ||
        exposure.isLoading ||
        externalSources.isInitialLoading ||
        liveConnections.isInitialLoading
    ) {
        return (
            <Page title="Semantic Layer" withFullHeight noContentPadding>
                <StudioPageSkeleton />
            </Page>
        );
    }

    // Older links put the source in ?source=; move it into the path.
    const legacySourceId = searchParams.get('source');
    if (legacySourceId && projectUuid) {
        return (
            <Navigate
                replace
                to={getSemanticStudioSourceUrl(projectUuid, legacySourceId)}
            />
        );
    }

    if (!permissions || !canOpen) {
        return <ForbiddenPanel subject="Semantic Layer" />;
    }
    if (projectError) {
        return <ErrorState error={projectError.error} />;
    }
    if (explores.error) {
        return <ErrorState error={explores.error.error} />;
    }
    if (exposure.error) {
        return <ErrorState error={exposure.error.error} />;
    }
    if (!realProject) {
        return <ForbiddenPanel subject="Semantic Layer" />;
    }

    return (
        <Page title="Semantic Layer" withFullHeight noContentPadding>
            <AgentLensContext.Provider value={agentLens}>
                <StudioCheckoutProvider value={checkout}>
                    <ChatOwnEndpointsContext.Provider value={chatEndpoints}>
                        <WorkbenchView
                            project={realProject}
                            permissions={
                                lensAgentUuid === null ? permissions : READ_ONLY
                            }
                            canOpenSettings={canOpenSettings}
                            isLiveAvailable={isLiveSourcesEnabled}
                            route={route}
                            onNavigate={onNavigate}
                        />
                    </ChatOwnEndpointsContext.Provider>
                </StudioCheckoutProvider>
            </AgentLensContext.Provider>
        </Page>
    );
};

export default SemanticStudioPage;
