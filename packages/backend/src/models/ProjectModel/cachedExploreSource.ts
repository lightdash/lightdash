export type CachedExploreSource = {
    name: string;
    sourceUuid: string | null;
    packageName: string | null;
    isError?: boolean;
};

export type CachedSourceCatalog = {
    sourceUuid: string;
    packageName: string;
    nodePackageNames: string[];
};

export const cachedExploreSourcesForSources = (
    explores: CachedExploreSource[],
    catalogs: CachedSourceCatalog[],
    currentSourceUuids: string[],
    requestedSourceUuids: string[],
    unstampedSourceUuid: string | null = null,
): Map<string, string> => {
    const currentSources = new Set(currentSourceUuids);
    const requestedSources = new Set(requestedSourceUuids);
    const packageOwners = new Map<string, Set<string>>();
    for (const { sourceUuid, packageName, nodePackageNames } of catalogs) {
        if (currentSources.has(sourceUuid)) {
            for (const name of [packageName, ...nodePackageNames]) {
                const owners = packageOwners.get(name) ?? new Set<string>();
                owners.add(sourceUuid);
                packageOwners.set(name, owners);
            }
        }
    }
    return new Map(
        explores.flatMap(
            ({ sourceUuid: stamp, packageName, name, isError }) => {
                let sourceUuid = stamp;
                if (!sourceUuid || !currentSources.has(sourceUuid)) {
                    const owners = packageName
                        ? packageOwners.get(packageName)
                        : undefined;
                    if (owners?.size === 1) [sourceUuid] = [...owners];
                    else if (!stamp && !isError && owners === undefined)
                        sourceUuid = unstampedSourceUuid;
                    else sourceUuid = null;
                }
                return sourceUuid && requestedSources.has(sourceUuid)
                    ? [[name, sourceUuid] as const]
                    : [];
            },
        ),
    );
};

export const cachedExploreNamesForSources = (
    explores: CachedExploreSource[],
    catalogs: CachedSourceCatalog[],
    currentSourceUuids: string[],
    requestedSourceUuids: string[],
): string[] => [
    ...cachedExploreSourcesForSources(
        explores,
        catalogs,
        currentSourceUuids,
        requestedSourceUuids,
    ).keys(),
];
