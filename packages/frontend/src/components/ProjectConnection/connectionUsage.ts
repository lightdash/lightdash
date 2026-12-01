import {
    type DbtSourceBindings,
    type ProjectDbtSourceSummary,
} from '@lightdash/common';

export const sourcesByConnection = (
    bindings: DbtSourceBindings,
    sources: ProjectDbtSourceSummary[],
): Map<string, ProjectDbtSourceSummary[]> => {
    const originalUuid = bindings.connections.find(
        (connection) => connection.isOriginal,
    )?.warehouseConnectionUuid;
    const usage = new Map<string, ProjectDbtSourceSummary[]>(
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
        if (connectionUuid) usage.get(connectionUuid)?.push(source);
    });
    return usage;
};
