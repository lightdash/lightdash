export const getWarehouseSettingsPath = (projectUuid: string) =>
    `/generalSettings/projectManagement/${projectUuid}/dataConnections/warehouse`;

export const getSemanticLayerSettingsPath = (projectUuid: string) =>
    `/generalSettings/projectManagement/${projectUuid}/dataConnections/semanticLayer`;

export const CONNECTION_SEARCH_PARAM = 'connection';
export const PROJECT_CONNECTION_ID = 'project';
export const NEW_CONNECTION_ID = 'new';

export const getWarehouseConnectionPath = (
    projectUuid: string,
    connectionId: string,
) =>
    `${getWarehouseSettingsPath(projectUuid)}?${CONNECTION_SEARCH_PARAM}=${encodeURIComponent(connectionId)}`;

export const SOURCE_SEARCH_PARAM = 'source';

export const getModelSourcePath = (projectUuid: string, sourceUuid: string) =>
    `${getSemanticLayerSettingsPath(projectUuid)}?${SOURCE_SEARCH_PARAM}=${encodeURIComponent(sourceUuid)}`;
