import { subject } from '@casl/ability';
import { ContentType, isSemanticLayerExplore } from '@lightdash/common';
import { useMatches } from '@mantine/core';
import { useLocalStorage } from 'react-use';
import { useChartTypesEnabled } from '../../../../../features/chartTypes/hooks/useChartTypesEnabled';
import { useDataAppVisualizations } from '../../../../../features/chartTypes/hooks/useDataAppVisualizations';
import { useRegistryChartTypes } from '../../../../../features/chartTypes/hooks/useRegistryChartTypes';
import { useExternalConnections } from '../../../../../features/externalConnections/hooks/useExternalConnections';
import { useLiveSourcesAvailability } from '../../../../../features/externalConnections/hooks/useLiveSourcesAvailability';
import { useEnabledLiveSources } from '../../../../../features/externalConnections/liveSources/enabledLiveSources';
import { useExternalSources } from '../../../../../features/externalSources/hooks/useExternalSources';
import { getSemanticStudioUrl } from '../../../../../features/semanticStudio/urls';
import { useOrganizationBrand } from '../../../../../hooks/organization/useOrganizationBrand';
import { useInfiniteContent } from '../../../../../hooks/useContent';
import { useExplores } from '../../../../../hooks/useExplores';
import { useIsTourAutoStartSuppressed } from '../../../../../hooks/useIsTourAutoStartSuppressed';
import { useOrganizationUsers } from '../../../../../hooks/useOrganizationUsers';
import useApp from '../../../../../providers/App/useApp';
import { useCanManageProject } from '../../hooks/useHomepageAbilities';
import { useIsNewOrg } from '../../hooks/useIsNewOrg';
import { type RecommendedActionsState } from '../useRecommendedActions';
import { buildSetupGuide, type SetupGuideRowId } from './setupGuideModel';

export const useSetupGuide = (
    projectUuid: string,
    actions: RecommendedActionsState,
) => {
    const { user, health } = useApp();
    const userUuid = user.data?.userUuid;
    const newOrg = useIsNewOrg();
    const liveSources = useLiveSourcesAvailability();
    const enabledLiveSources = useEnabledLiveSources();
    const canManageProject = useCanManageProject(projectUuid);
    // visibleActions is empty on the playground, where setup has no place
    const isEligible =
        newOrg.isNewOrg &&
        canManageProject &&
        actions.visibleActions.length > 0;
    const enabled = { enabled: isEligible };

    const explores = useExplores(projectUuid, true, false, enabled);
    // These hooks take no enabled option; an undefined project keeps them idle
    const gatedProjectUuid =
        isEligible && health.data?.license?.valid ? projectUuid : undefined;
    const connections = useExternalConnections(
        liveSources.isAvailable ? gatedProjectUuid : undefined,
    );
    const sources = useExternalSources(gatedProjectUuid);
    const brand = useOrganizationBrand(enabled);
    const users = useOrganizationUsers(enabled);
    const charts = useInfiniteContent(
        {
            projectUuids: [projectUuid],
            contentTypes: [ContentType.CHART],
            pageSize: 1,
        },
        enabled,
    );
    const chartTypesEnabled = useChartTypesEnabled();
    const chartTypes = useDataAppVisualizations(
        isEligible && chartTypesEnabled.enabled ? projectUuid : undefined,
    );

    // Dismissal is per user and project in localStorage, the server skip table only accepts checklist keys
    const [isDismissed, setIsDismissed] = useLocalStorage<boolean>(
        `homepage-setup-guide-dismissed-${userUuid ?? 'anon'}-${projectUuid}`,
    );
    const isAutoOpenSuppressed = useIsTourAutoStartSuppressed();
    // Below xl the open dock overlaps the centred hero, so it starts as a pill
    const isNarrow = useMatches(
        { base: true, xl: false },
        { getInitialValueInEffect: false },
    );

    // Same per-browser store for steps the server skip table can't hold
    const [skippedRows, setSkippedRows] = useLocalStorage<SetupGuideRowId[]>(
        `homepage-setup-guide-skipped-${userUuid ?? 'anon'}-${projectUuid}`,
        [],
    );

    // Hold a slot while eligibility resolves so the guide doesn't push the page down
    const isLoading =
        canManageProject &&
        (newOrg.isLoading ||
            (newOrg.isNewOrg &&
                (actions.isLoading ||
                    [explores, brand].some(
                        (query) => query.isInitialLoading,
                    ))));

    const chartCount = charts.data
        ? (charts.data.pages[0]?.pagination?.totalResults ?? 0)
        : null;
    const canSuggestChartTypes =
        isEligible && chartTypesEnabled.enabled && (chartCount ?? 0) > 0;
    const registry = useRegistryChartTypes(projectUuid, canSuggestChartTypes);
    const semanticExplores = (explores.data ?? []).filter(
        isSemanticLayerExplore,
    );
    const liveConnections = (connections.data ?? []).filter(
        ({ kind }) => kind === 'live_source',
    );
    const semanticStudioUrl = getSemanticStudioUrl(projectUuid, { ref: null });
    const sections = buildSetupGuide({
        projectUuid,
        statuses: actions.statuses,
        visibleActions: actions.visibleActions,
        skippedActions: actions.skippedActions,
        skippedRows: skippedRows ?? [],
        semanticModelCount: semanticExplores.length,
        chartCount: chartCount ?? 0,
        chartTypeNames: (chartTypes.data?.pages[0]?.data ?? []).map(
            ({ name }) => name,
        ),
        semanticStudioUrl,
        canAddLiveSources:
            liveSources.isAvailable &&
            enabledLiveSources.connectors.length > 0 &&
            !!user.data?.ability.can(
                'manage',
                subject('LiveSource', {
                    organizationUuid: user.data.organizationUuid,
                    projectUuid,
                }),
            ),
        appSourceNames: [
            ...liveConnections.map(({ name }) => name),
            ...(sources.data ?? []).map(({ name }) => name),
        ],
        liveIntegrations: enabledLiveSources.connectors,
        brand: brand.data ?? null,
        teammateCount: (users.data ?? []).filter(
            (member) => member.userUuid !== userUuid,
        ).length,
        libraryChartTypes:
            canSuggestChartTypes && registry.data?.registryEnabled
                ? registry.data.charts
                : null,
    });

    return {
        isEligible,
        isLoading,
        sections,
        semanticExplores,
        liveConnections,
        semanticStudioUrl,
        chartCount,
        isDismissed: isDismissed ?? (isNarrow || isAutoOpenSuppressed),
        setIsDismissed: (next: boolean) => setIsDismissed(next),
        skipRow: (id: SetupGuideRowId) =>
            setSkippedRows([...(skippedRows ?? []), id]),
        restoreRow: (id: SetupGuideRowId) =>
            setSkippedRows((skippedRows ?? []).filter((row) => row !== id)),
        skipAction: actions.skipAction,
        restoreAction: actions.restoreAction,
    };
};

export type SetupGuideState = ReturnType<typeof useSetupGuide>;
