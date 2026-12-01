/**
 * Builds the page's model from what the project really has: its explores,
 * external sources (CSV uploads and Google Sheets) and live sources.
 */
import {
    DbtProjectType,
    ExploreType,
    ExternalSourceStatus,
    ExternalSourceType,
    getExternalSourceDisplayName,
    getLegacyLiveSourceName,
    isSummaryExploreError,
    type ExternalConnectionListItem,
    type ExternalSource,
    type ExternalSourceRef,
    type Project as LightdashProject,
    type ProjectDbtSourceSummary,
    type SummaryExplore,
    type WarehouseConnection as ProjectWarehouseConnection,
} from '@lightdash/common';
import { getWarehouseLabel } from '../../components/ProjectConnection/ProjectConnectFlow/utils';
import {
    isAvailableLiveSource,
    LIVE_SOURCE_CATALOG,
} from '../externalConnections/liveSources/liveSourceCatalog';
import {
    type Explore,
    type Project,
    type Source,
    type WarehouseConnection,
} from './model';

const SETTINGS = '/generalSettings/projectManagement/:projectUuid';

export const WAREHOUSE_SOURCE_ID = 'warehouse';
const WAREHOUSE_SETTINGS_PATH = `${SETTINGS}/settings`;
const VIRTUAL_VIEWS_SOURCE_ID = 'virtual-views';

const DBT_ORIGINS: Partial<Record<DbtProjectType, string>> = {
    [DbtProjectType.DBT]: 'dbt project on the server',
    [DbtProjectType.DBT_CLOUD_IDE]: 'dbt Cloud',
    [DbtProjectType.NONE]: 'Deployed from the CLI',
    [DbtProjectType.MANIFEST]: 'Uploaded dbt manifest',
};

const dbtOrigin = (project: LightdashProject): string => {
    const connection = project.dbtConnection;
    if ('repository' in connection && connection.repository) {
        return `${connection.repository} @ ${connection.branch}`;
    }
    return DBT_ORIGINS[connection.type] ?? 'dbt project';
};

const warehouseSource = (project: LightdashProject): Source => ({
    id: WAREHOUSE_SOURCE_ID,
    kind: 'modelled',
    type: 'dbt',
    name: project.name,
    origin: dbtOrigin(project),
    onWarehouse: true,
    status: null,
    settingsPath: WAREHOUSE_SETTINGS_PATH,
});

const sourceOrigin = (source: ProjectDbtSourceSummary): string => {
    if (source.repository) {
        return source.branch
            ? `${source.repository} @ ${source.branch}`
            : source.repository;
    }
    return (source.type && DBT_ORIGINS[source.type]) ?? 'dbt project';
};

/** The primary source keeps the warehouse id, so links to it outlive a second source. */
const semanticLayerSource = (
    project: LightdashProject,
    source: ProjectDbtSourceSummary,
    warehouse: WarehouseConnection | undefined,
): Source => ({
    ...warehouseSource(project),
    id: source.isPrimary ? WAREHOUSE_SOURCE_ID : source.projectDbtSourceUuid,
    name: source.name,
    origin: source.isPrimary ? dbtOrigin(project) : sourceOrigin(source),
    warehouse,
});

const virtualViewsSource: Source = {
    id: VIRTUAL_VIEWS_SOURCE_ID,
    kind: 'sqlViews',
    type: 'sqlView',
    name: 'Virtual views',
    origin: 'Saved from the SQL runner',
    onWarehouse: true,
    status: null,
    settingsPath: null,
};

const externalSource = (source: ExternalSource): Source => ({
    id: source.sourceUuid,
    kind: 'files',
    type: source.type === ExternalSourceType.CSV ? 'csv' : 'sheets',
    name: getExternalSourceDisplayName(source),
    origin:
        source.type === ExternalSourceType.CSV ? 'CSV upload' : 'Google Sheet',
    onWarehouse: false,
    status:
        source.status === ExternalSourceStatus.ERROR
            ? (source.errorMessage ?? 'The last refresh failed')
            : null,
    // Managed on the external sources page, not in settings.
    settingsPath: null,
});

/** Live explores are named `<source name>_<definition>`. */
const liveSourceName = (connection: ExternalConnectionListItem) =>
    connection.liveSourceName ??
    (connection.apiSource
        ? getLegacyLiveSourceName(
              connection.apiSource.connector,
              connection.externalConnectionUuid,
          )
        : null);

const liveSource = (connection: ExternalConnectionListItem): Source => ({
    id: connection.externalConnectionUuid,
    kind: 'live',
    type: 'live',
    name: connection.name,
    origin: 'Live source',
    onWarehouse: false,
    status: null,
    integration: connection.apiSource?.connector,
    connectionUuid: connection.externalConnectionUuid,
    // Managed on the live sources page, not in settings.
    settingsPath: null,
});

/**
 * People who can't list the sources still see what they can query: each
 * explore stands for its own source, named after itself.
 */
/**
 * Live explores start with their source's name, which by default is the
 * integration's id or connector (`posthog_events`, `search_console_…`), so
 * the explore name is enough to show the integration's logo.
 */
const INTEGRATION_PREFIXES = LIVE_SOURCE_CATALOG.filter(isAvailableLiveSource)
    .flatMap(({ id, connector }) => [
        { prefix: `${id}_`, connector },
        { prefix: `${connector}_`, connector },
    ])
    .sort((a, b) => b.prefix.length - a.prefix.length);

const integrationOf = (exploreName: string) =>
    INTEGRATION_PREFIXES.find(({ prefix }) => exploreName.startsWith(prefix))
        ?.connector;

const unlistedLiveSource = (explore: SummaryExplore): Source => ({
    id: `live:${explore.name}`,
    kind: 'live',
    type: 'live',
    name: explore.label || explore.name,
    origin: 'Live source',
    onWarehouse: false,
    status: null,
    integration: integrationOf(explore.name),
    settingsPath: null,
});

const unlistedExternalSource = (
    explore: SummaryExplore,
    ref: ExternalSourceRef,
): Source => ({
    id: ref.sourceUuid,
    kind: 'files',
    type: ref.sourceType === ExternalSourceType.CSV ? 'csv' : 'sheets',
    name: explore.label || explore.name,
    origin:
        ref.sourceType === ExternalSourceType.CSV
            ? 'CSV upload'
            : 'Google Sheet',
    onWarehouse: false,
    status: null,
    settingsPath: null,
});

const groupPathOf = (explore: SummaryExplore): string[] => {
    if (explore.groups && explore.groups.length > 0) return explore.groups;
    return explore.groupLabel ? [explore.groupLabel] : [];
};

export const buildRealProject = ({
    project,
    explores,
    externalSources,
    liveConnections,
    dbtSources,
    warehouseConnections,
}: {
    project: LightdashProject;
    explores: SummaryExplore[];
    externalSources: ExternalSource[];
    liveConnections: ExternalConnectionListItem[];
    /** The project's semantic layer sources; empty when they can't be listed. */
    dbtSources: ProjectDbtSourceSummary[];
    /** The project's named connections; empty when it has one or they can't be listed. */
    warehouseConnections: ProjectWarehouseConnection[];
}): Project => {
    const warehouseType = project.warehouseConnection?.type;
    const warehouseLabel = warehouseType
        ? getWarehouseLabel(warehouseType)
        : null;
    const projectWarehouse: WarehouseConnection | undefined =
        warehouseType && warehouseLabel
            ? { type: warehouseType, label: warehouseLabel, name: null }
            : undefined;
    // A null binding is the project's original connection
    const warehouseOf = (
        explore: SummaryExplore,
    ): WarehouseConnection | undefined => {
        const connection = warehouseConnections.find(
            ({ warehouseConnectionUuid, isOriginal }) =>
                explore.warehouseConnectionUuid
                    ? warehouseConnectionUuid ===
                      explore.warehouseConnectionUuid
                    : isOriginal,
        );
        const label = connection
            ? getWarehouseLabel(connection.warehouseType)
            : null;
        return connection && label
            ? {
                  type: connection.warehouseType,
                  label,
                  name: connection.name,
              }
            : projectWarehouse;
    };
    const primaryDbtSource = dbtSources.find(({ isPrimary }) => isPrimary);
    // One source stands for the whole project, under the project's name
    const modelledSource = (explore: SummaryExplore): Source => {
        if (dbtSources.length < 2) return warehouseSource(project);
        const dbtSource =
            dbtSources.find(
                ({ projectDbtSourceUuid }) =>
                    projectDbtSourceUuid === explore.dbtSourceUuid,
            ) ?? primaryDbtSource;
        return dbtSource
            ? semanticLayerSource(project, dbtSource, warehouseOf(explore))
            : warehouseSource(project);
    };
    const live = liveConnections
        .map((connection) => ({
            connection,
            prefix: liveSourceName(connection),
        }))
        .filter(
            (entry): entry is typeof entry & { prefix: string } =>
                entry.prefix !== null,
        )
        // Longest first, so `posthog_2` wins over `posthog`.
        .sort((a, b) => b.prefix.length - a.prefix.length);
    const sources = new Map<string, Source>();
    const register = (source: Source) => {
        if (!sources.has(source.id)) sources.set(source.id, source);
        return source;
    };

    const sourceOf = (explore: SummaryExplore): Source | null => {
        switch (explore.type) {
            case ExploreType.VIRTUAL:
                return register(virtualViewsSource);
            case ExploreType.EXTERNAL_SOURCE: {
                const ref =
                    'externalSource' in explore
                        ? explore.externalSource
                        : undefined;
                if (!ref) return null;
                const found = externalSources.find(
                    ({ sourceUuid }) => sourceUuid === ref.sourceUuid,
                );
                return register(
                    found
                        ? externalSource(found)
                        : unlistedExternalSource(explore, ref),
                );
            }
            case ExploreType.API_SOURCE: {
                const match = live.find(({ prefix }) =>
                    explore.name.startsWith(`${prefix}_`),
                );
                return register(
                    match
                        ? liveSource(match.connection)
                        : unlistedLiveSource(explore),
                );
            }
            case ExploreType.PRE_AGGREGATE:
                return null;
            default:
                return register(modelledSource(explore));
        }
    };

    const realExplores = explores.flatMap((summary): Explore[] => {
        const source = sourceOf(summary);
        if (!source) return [];
        return [
            {
                id: summary.name,
                name: summary.name,
                label: summary.label || summary.name,
                sourceId: source.id,
                // A live source's explores sit under the source already;
                // their group label is for the explorer's list
                groupPath:
                    summary.type === ExploreType.API_SOURCE
                        ? []
                        : groupPathOf(summary),
                description: summary.description ?? '',
                warnings: isSummaryExploreError(summary)
                    ? (summary.errors ?? []).map(({ message }) => message)
                    : (summary.warnings ?? []).map(({ message }) => message),
            },
        ];
    });

    // A source with no explores yet (just added, or its build failed) still
    // has a page, so it can be fixed or removed.
    for (const { connection } of live) register(liveSource(connection));
    for (const source of externalSources) register(externalSource(source));

    return {
        id: project.projectUuid,
        name: project.name,
        warehouse: projectWarehouse,
        sources: [...sources.values()],
        explores: realExplores,
    };
};
