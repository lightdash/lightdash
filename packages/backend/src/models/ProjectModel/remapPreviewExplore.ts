import {
    getExploreSourceUuid,
    isExploreError,
    type Explore,
    type ExploreError,
} from '@lightdash/common';

export const remapPreviewExplore = (
    explore: Explore | ExploreError,
    sourceUuids: ReadonlyMap<string, string | null>,
): Explore | ExploreError | null => {
    const remap = (uuid: string | null | undefined) =>
        uuid ? sourceUuids.get(uuid) : undefined;
    const { dbtModelIdentity, tables } = explore;
    const localOwner = remap(
        getExploreSourceUuid(explore) ?? dbtModelIdentity?.sourceUuid,
    );
    if (localOwner === null) return null;

    const localModelSource = remap(dbtModelIdentity?.sourceUuid);
    const copied: (Explore | ExploreError) & { dbtSourceUuid?: string } = {
        ...explore,
        ...(localOwner && isExploreError(explore)
            ? { dbtSourceUuid: localOwner }
            : {}),
        ...(dbtModelIdentity && localModelSource
            ? {
                  dbtModelIdentity: {
                      ...dbtModelIdentity,
                      sourceUuid: localModelSource,
                  },
              }
            : {}),
        ...(tables
            ? {
                  tables: Object.fromEntries(
                      Object.entries(tables).map(([name, table]) => {
                          const localUuid = remap(table.dbtSourceUuid);
                          return [
                              name,
                              localUuid
                                  ? { ...table, dbtSourceUuid: localUuid }
                                  : table,
                          ];
                      }),
                  ),
              }
            : {}),
    };
    return copied;
};
