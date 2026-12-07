export type CachedExploreSource = {
    name: string;
    sourceUuid: string | null;
    packageName: string | null;
    isError?: boolean;
};

export type NamedCachedExploreSource = CachedExploreSource & {
    sourceName: string | null;
};

export const resolveNamedCachedExploreSources = (
    explores: readonly NamedCachedExploreSource[],
    sourceNames: ReadonlyMap<string, string>,
    {
        catalogs = [],
        inferPackagesFromExplores = false,
    }: {
        catalogs?: readonly CachedSourceCatalog[];
        inferPackagesFromExplores?: boolean;
    } = {},
): Map<string, string> => {
    const uuidsByName = new Map<string, string | null>();
    for (const [uuid, name] of sourceNames) {
        uuidsByName.set(name, uuidsByName.has(name) ? null : uuid);
    }
    const owners = new Map<string, string>();
    const knownSources = new Set<string>();
    const packageOwners = new Map<string, string | null>();
    const notePackageOwner = (packageName: string, sourceUuid: string) => {
        const existing = packageOwners.get(packageName);
        packageOwners.set(
            packageName,
            existing === undefined || existing === sourceUuid
                ? sourceUuid
                : null,
        );
    };
    catalogs.forEach(({ sourceUuid, packageName, nodePackageNames }) => {
        if (!sourceNames.has(sourceUuid)) return;
        knownSources.add(sourceUuid);
        for (const name of [packageName, ...nodePackageNames]) {
            notePackageOwner(name, sourceUuid);
        }
    });
    explores.forEach((explore) => {
        const sourceUuid =
            explore.sourceUuid ??
            (explore.sourceName && explore.packageName
                ? uuidsByName.get(explore.sourceName)
                : null);
        if (!sourceUuid || !sourceNames.has(sourceUuid)) return;
        owners.set(explore.name, sourceUuid);
        knownSources.add(sourceUuid);
        if (inferPackagesFromExplores && explore.packageName)
            notePackageOwner(explore.packageName, sourceUuid);
    });
    if (inferPackagesFromExplores && knownSources.size !== sourceNames.size)
        return owners;
    explores.forEach((explore) => {
        if (explore.sourceUuid || explore.sourceName || !explore.packageName)
            return;
        const owner = packageOwners.get(explore.packageName);
        if (owner) owners.set(explore.name, owner);
    });
    return owners;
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
