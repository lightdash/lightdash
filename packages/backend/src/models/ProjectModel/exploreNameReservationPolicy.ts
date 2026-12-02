export type ExploreNamePolicyModel = {
    ownerKey: string;
    sourceKey: string;
    modelName: string;
};

type ExploreNamePolicyAllocation = {
    name: string;
    ownerKey: string | null;
};

export const planExploreNameClaims = ({
    candidates,
    savedModels,
    inferredModels = [],
    allocations,
}: {
    candidates: ExploreNamePolicyModel[];
    savedModels: ExploreNamePolicyModel[];
    inferredModels?: ExploreNamePolicyModel[];
    allocations: ExploreNamePolicyAllocation[];
}): {
    reservations: string[];
    releases: string[];
    plainClaims: { ownerKey: string; name: string }[];
} => {
    const owners = new Set(
        allocations.flatMap(({ ownerKey }) =>
            ownerKey === null ? [] : [ownerKey],
        ),
    );
    const sourcesByModelName = (models: ExploreNamePolicyModel[]) => {
        const sourcesByName = new Map<string, Set<string>>();
        models.forEach(({ sourceKey, modelName }) => {
            const sources = sourcesByName.get(modelName) ?? new Set<string>();
            sources.add(sourceKey);
            sourcesByName.set(modelName, sources);
        });
        return sourcesByName;
    };
    const sourcesWithModel = sourcesByModelName([
        ...savedModels,
        ...candidates,
    ]);
    const sourcesWantingName = sourcesByModelName([
        ...inferredModels,
        ...candidates.filter(({ ownerKey }) => !owners.has(ownerKey)),
    ]);
    const releases = allocations
        .filter(
            ({ name, ownerKey }) =>
                ownerKey === null &&
                (sourcesWithModel.get(name)?.size ?? 0) <= 1,
        )
        .map(({ name }) => name)
        .sort();
    const blockedNames = new Set(
        allocations
            .map(({ name }) => name)
            .filter((name) => !releases.includes(name)),
    );
    const reservations = [...sourcesWantingName]
        .filter(
            ([modelName, sources]) =>
                sources.size > 1 && !blockedNames.has(modelName),
        )
        .map(([modelName]) => modelName)
        .sort();
    reservations.forEach((name) => blockedNames.add(name));
    const plainClaims: { ownerKey: string; name: string }[] = [];
    [...candidates]
        .sort((left, right) => {
            if (left.ownerKey === right.ownerKey) return 0;
            return left.ownerKey < right.ownerKey ? -1 : 1;
        })
        .forEach(({ ownerKey, modelName }) => {
            if (owners.has(ownerKey) || blockedNames.has(modelName)) return;
            plainClaims.push({ ownerKey, name: modelName });
            owners.add(ownerKey);
            blockedNames.add(modelName);
        });
    return { reservations, releases, plainClaims };
};
