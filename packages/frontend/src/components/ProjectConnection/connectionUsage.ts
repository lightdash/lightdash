import {
    type DbtSourceBindings,
    type ProjectDbtSourceSummary,
} from '@lightdash/common';

export const boundConnectionUuid = (
    bindings: DbtSourceBindings,
    source: ProjectDbtSourceSummary,
    firstSourceCanMove: boolean,
): string | undefined =>
    source.isPrimary && !firstSourceCanMove
        ? undefined
        : (bindings.sources.find(
              (binding) =>
                  binding.projectDbtSourceUuid === source.projectDbtSourceUuid,
          )?.warehouseConnectionUuid ?? undefined);

export const sourcesByConnection = (
    bindings: DbtSourceBindings,
    sources: ProjectDbtSourceSummary[],
    firstSourceCanMove: boolean,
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
        const connectionUuid =
            boundConnectionUuid(bindings, source, firstSourceCanMove) ??
            originalUuid;
        if (connectionUuid) usage.get(connectionUuid)?.push(source);
    });
    return usage;
};
