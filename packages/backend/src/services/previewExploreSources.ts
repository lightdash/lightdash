import {
    getExploreSourceUuid,
    isExploreError,
    isUserManagedExplore,
    type Explore,
    type ExploreError,
} from '@lightdash/common';
import { type ProjectDbtSourcesModel } from '../models/ProjectDbtSourcesModel';
import { type ProjectModel } from '../models/ProjectModel/ProjectModel';
import { isCliDeployedSource } from './cliDeployedSource';

type PreviewSourceModels = {
    projectModel: Pick<ProjectModel, 'getDbtSourceIdentity'>;
    projectDbtSourcesModel: Pick<ProjectDbtSourcesModel, 'getSources'>;
};

const loadPreviewSourceUuids = async (
    models: PreviewSourceModels,
    upstreamProjectUuid: string,
    previewProjectUuid: string,
): Promise<ReadonlyMap<string, string | null>> => {
    const [upstream, preview, upstreamSources, previewSources] =
        await Promise.all([
            models.projectModel.getDbtSourceIdentity(upstreamProjectUuid),
            models.projectModel.getDbtSourceIdentity(previewProjectUuid),
            models.projectDbtSourcesModel.getSources(upstreamProjectUuid),
            models.projectDbtSourcesModel.getSources(previewProjectUuid),
        ]);
    const sourceUuids = new Map<string, string | null>([
        [upstream.dbtSourceUuid, preview.dbtSourceUuid],
    ]);
    const previewUuidsByName = new Map(
        previewSources.map(({ name, projectDbtSourceUuid }) => [
            name,
            projectDbtSourceUuid,
        ]),
    );
    for (const source of upstreamSources) {
        const localUuid = previewUuidsByName.get(source.name);
        if (localUuid !== undefined || isCliDeployedSource(source))
            sourceUuids.set(source.projectDbtSourceUuid, localUuid ?? null);
    }
    return sourceUuids;
};

const remapExplore = (
    explore: Explore | ExploreError,
    owner: string | null | undefined,
    sourceUuids: ReadonlyMap<string, string | null>,
): Explore | ExploreError | null => {
    const remap = (uuid: string | null | undefined) =>
        uuid ? sourceUuids.get(uuid) : undefined;
    const { dbtModelIdentity, tables } = explore;
    const localOwner = remap(owner);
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

export async function* remapPreviewExploreSources(
    models: PreviewSourceModels,
    upstreamProjectUuid: string,
    previewProjectUuid: string,
    explores: AsyncIterable<Explore | ExploreError>,
): AsyncIterable<Explore | ExploreError> {
    let sourceUuids: ReadonlyMap<string, string | null> | undefined;
    for await (const explore of explores) {
        const owner =
            getExploreSourceUuid(explore) ??
            explore.dbtModelIdentity?.sourceUuid;
        const hasSource =
            owner ||
            Object.values(explore.tables ?? {}).some(
                (table) => table.dbtSourceUuid,
            );
        if (hasSource && !isUserManagedExplore(explore)) {
            sourceUuids ??= await loadPreviewSourceUuids(
                models,
                upstreamProjectUuid,
                previewProjectUuid,
            );
            const copy = remapExplore(explore, owner, sourceUuids);
            if (copy) yield copy;
        } else {
            yield explore;
        }
    }
}
