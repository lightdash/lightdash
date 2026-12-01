export const getWarehouseSettingsPath = (projectUuid: string) =>
    `/generalSettings/projectManagement/${projectUuid}/dataConnections/warehouse`;

export const getSemanticLayerSettingsPath = (projectUuid: string) =>
    `/generalSettings/projectManagement/${projectUuid}/dataConnections/semanticLayer`;
