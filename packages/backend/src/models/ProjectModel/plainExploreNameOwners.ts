import {
    boundExploreName,
    ExploreType,
    isUserManagedExplore,
    type PlainExploreNameOwner,
    type PlainExploreNameOwners,
    type PrefixedExploreName,
    type PrefixedExploreNames,
} from '@lightdash/common';

export type PlainExploreNameAllocation = {
    name: string;
    source_key: string;
    model_name: string;
    is_reserved: boolean;
};

export type PlainExploreNameCachedExplore = {
    name: string;
    sourceUuid: string | null;
    modelName: string | null;
    type: string | null;
    isNameCollision: boolean;
};

export const planPlainExploreNameOwners = ({
    primarySourceUuid,
    sources,
    allocations,
    cachedExplores,
}: {
    primarySourceUuid: string;
    sources: readonly { projectDbtSourceUuid: string; name: string }[];
    allocations: readonly PlainExploreNameAllocation[];
    cachedExplores: readonly PlainExploreNameCachedExplore[];
}): PlainExploreNameOwners => {
    const sourceNames = new Map(
        sources.map((source) => [source.projectDbtSourceUuid, source.name]),
    );
    const owners = new Map<string, PlainExploreNameOwner>();
    const setOwner = (modelName: string, sourceUuid: string) => {
        const sourceName = sourceNames.get(sourceUuid);
        if (sourceName !== undefined)
            owners.set(modelName, { sourceUuid, sourceName });
    };
    allocations.forEach((allocation) => {
        if (
            allocation.is_reserved ||
            allocation.name !== boundExploreName(allocation.model_name)
        )
            return;
        setOwner(
            allocation.model_name,
            allocation.source_key === 'primary'
                ? primarySourceUuid
                : allocation.source_key,
        );
    });
    const allocatedNames = new Set(
        allocations.map((allocation) => allocation.name),
    );
    cachedExplores.forEach((explore) => {
        if (
            allocatedNames.has(explore.name) ||
            explore.isNameCollision ||
            explore.type === ExploreType.PRE_AGGREGATE ||
            isUserManagedExplore({
                type: (explore.type ?? undefined) as ExploreType | undefined,
            }) ||
            (explore.modelName !== null &&
                boundExploreName(explore.modelName) !== explore.name)
        )
            return;
        setOwner(
            explore.modelName ?? explore.name,
            explore.sourceUuid ?? primarySourceUuid,
        );
    });
    return owners;
};

export const planPrefixedExploreNames = ({
    primarySourceUuid,
    sources,
    allocations,
}: {
    primarySourceUuid: string;
    sources: readonly { projectDbtSourceUuid: string; name: string }[];
    allocations: readonly PlainExploreNameAllocation[];
}): PrefixedExploreNames => {
    const sourceUuids = new Set(
        sources.map((source) => source.projectDbtSourceUuid),
    );
    const prefixed = new Map<string, PrefixedExploreName[]>();
    allocations.forEach((allocation) => {
        if (
            allocation.is_reserved ||
            allocation.name === boundExploreName(allocation.model_name)
        )
            return;
        const sourceUuid =
            allocation.source_key === 'primary'
                ? primarySourceUuid
                : allocation.source_key;
        if (!sourceUuids.has(sourceUuid)) return;
        prefixed.set(allocation.model_name, [
            ...(prefixed.get(allocation.model_name) ?? []),
            { sourceUuid, exploreName: allocation.name },
        ]);
    });
    return prefixed;
};
