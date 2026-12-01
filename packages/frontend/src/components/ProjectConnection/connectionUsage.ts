import {
    type DbtSourceBindings,
    type ProjectDbtSourceSummary,
} from '@lightdash/common';

export const sourceNamesByConnection = (
    bindings: DbtSourceBindings,
    sources: ProjectDbtSourceSummary[],
): Map<string, string[]> => {
    const originalUuid = bindings.connections.find(
        (connection) => connection.isOriginal,
    )?.warehouseConnectionUuid;
    const usage = new Map<string, string[]>(
        bindings.connections.map((connection) => [
            connection.warehouseConnectionUuid,
            [],
        ]),
    );
    sources.forEach((source) => {
        const boundUuid = source.isPrimary
            ? undefined
            : bindings.sources.find(
                  (binding) =>
                      binding.projectDbtSourceUuid ===
                      source.projectDbtSourceUuid,
              )?.warehouseConnectionUuid;
        const connectionUuid = boundUuid ?? originalUuid;
        if (connectionUuid) usage.get(connectionUuid)?.push(source.name);
    });
    return usage;
};

export const connectionUsageLabel = (sourceNames: string[]): string =>
    sourceNames.length > 0
        ? `Used by ${sourceNames.join(', ')}`
        : 'SQL runner only';
