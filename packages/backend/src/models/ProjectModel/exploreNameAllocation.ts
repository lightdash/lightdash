import {
    boundExploreName,
    ConflictError,
    ExploreType,
    getDeferredExploreName,
    getPreAggregateExploreName,
    InlineErrorType,
    isExploreError,
    isUserManagedExplore,
    type DbtExploreIdentity,
    type DbtModelNode,
    type Explore,
    type ExploreError,
} from '@lightdash/common';
import { chunk } from 'es-toolkit/compat';
import { type Knex } from 'knex';
import { createHash } from 'node:crypto';
import {
    ExploreNameAllocationsTableName,
    isOwnedExploreNameAllocation,
    type DbExploreNameAllocation,
    type DbOwnedExploreNameAllocation,
} from '../../database/entities/exploreNameAllocations';
import {
    CachedExploreStagingTableName,
    CachedExploreTableName,
} from '../../database/entities/projects';
import { rewriteAllocatedExplore } from './allocatedExploreReferences';
import { planExploreNameClaims } from './exploreNameReservationPolicy';

export type ExploreNaming = {
    mode: 'refresh' | 'deploy';
    models: DbtExploreIdentity[];
    refreshedSourceUuids: string[];
    warnings: string[];
    onPublished?: (explores: (Explore | ExploreError)[]) => void;
    cachedExploreSources?: ReadonlyMap<string, string>;
    // Last compile position of each staged explore name, set by the save.
    stagedPositions?: ReadonlyMap<string, number>;
    sourceMapping?: {
        sourcesByPackage: ReadonlyMap<string, string>;
        sourceAliases: ReadonlyMap<string, string>;
    };
};

export const getExploreIdentities = (
    models: Pick<
        DbtModelNode,
        | 'lightdash_source_uuid'
        | 'lightdash_source_name'
        | 'package_name'
        | 'unique_id'
        | 'version'
        | 'latest_version'
        | 'name'
    >[],
): DbtExploreIdentity[] =>
    models.map((model) => ({
        sourceUuid: model.lightdash_source_uuid ?? null,
        sourceName: model.lightdash_source_name ?? null,
        packageName: model.package_name,
        uniqueId: model.unique_id,
        version: model.version,
        latestVersion: model.latest_version,
        modelName: model.name,
    }));

type Candidate = { identity: DbtExploreIdentity; references: Set<string> };

const mapLineageNames = (
    table: Explore['tables'][string],
    lookup: ReadonlyMap<string, string>,
    names: Map<string, string>,
) => {
    Object.entries(table.lineageGraph ?? {}).forEach(
        ([lineageName, dependencies]) =>
            [lineageName, ...dependencies.map(({ name }) => name)].forEach(
                (reference) => {
                    const assigned = lookup.get(reference);
                    if (assigned) names.set(reference, assigned);
                },
            ),
    );
};

export const getLegacyPrimaryExploreNames = async (
    database: Knex | Knex.Transaction,
    projectUuid: string,
): Promise<string[]> => {
    const allocations = await database(ExploreNameAllocationsTableName)
        .where('project_uuid', projectUuid)
        .first();
    if (allocations) return [];
    const cached = await database(CachedExploreTableName)
        .where('project_uuid', projectUuid)
        .select('name', 'explore', 'warehouse_connection_uuid');
    const dbtExplores = cached.filter(
        ({ explore }) =>
            !isUserManagedExplore(explore) && !isExploreError(explore),
    );
    if (
        dbtExplores.some(
            ({ explore, warehouse_connection_uuid }) =>
                warehouse_connection_uuid !== null ||
                !explore.tables?.[explore.baseTable] ||
                explore.dbtModelIdentity?.sourceUuid != null ||
                Object.values(explore.tables as Explore['tables']).some(
                    (table) =>
                        table.dbtSourceUuid !== undefined ||
                        table.dbtSourceName !== undefined,
                ),
        )
    )
        return [];
    return dbtExplores.map(({ name }) => name);
};

export const allocateStagedExploreNames = async (
    trx: Knex.Transaction,
    projectUuid: string,
    saveUuid: string,
    naming: ExploreNaming,
): Promise<{
    names: string[];
    explores: (Explore | ExploreError)[];
    warnings: string[];
    activeSourceUuids: string[];
}> => {
    const project = await trx('projects')
        .select('dbt_source_uuid', 'dbt_source_name')
        .where('project_uuid', projectUuid)
        .first();
    const primaryUuid = project?.dbt_source_uuid ?? projectUuid;
    const sources = await trx('project_dbt_sources')
        .select('project_dbt_source_uuid', 'name')
        .where('project_uuid', projectUuid);
    const sourceNames = new Map([
        [primaryUuid, project?.dbt_source_name ?? 'primary'],
        ...sources.map(
            (source) => [source.project_dbt_source_uuid, source.name] as const,
        ),
    ]);
    const keyForSource = (uuid: string | null) =>
        uuid === null || uuid === primaryUuid ? 'primary' : uuid;
    const sourceKey = (identity: DbtExploreIdentity) =>
        keyForSource(identity.sourceUuid);
    const ownerKey = (identity: DbtExploreIdentity) =>
        JSON.stringify([
            sourceKey(identity),
            identity.packageName,
            identity.uniqueId,
            identity.modelName,
        ]);
    const allocationIdentity = (
        allocation: DbOwnedExploreNameAllocation,
    ): DbtExploreIdentity => ({
        sourceUuid:
            allocation.source_key === 'primary'
                ? primaryUuid
                : allocation.source_key,
        sourceName: allocation.source_name,
        packageName: allocation.package_name,
        uniqueId: allocation.model_unique_id,
        modelName: allocation.model_name,
    });
    let cached = await trx(CachedExploreTableName)
        .where('project_uuid', projectUuid)
        .select('name', 'explore', 'warehouse_connection_uuid');
    const carriedSources = new WeakMap<Explore | ExploreError, string>();
    cached.forEach(({ name, explore }) => {
        const sourceUuid = naming.cachedExploreSources?.get(name);
        if (sourceUuid) carriedSources.set(explore, sourceUuid);
    });
    if (naming.sourceMapping) {
        const { sourcesByPackage, sourceAliases } = naming.sourceMapping;
        const changed: { name: string; explore: Explore | ExploreError }[] = [];
        cached = cached.map((row) => {
            const explore = row.explore as Explore | ExploreError;
            if (isUserManagedExplore(explore)) return row;
            const table = explore.tables?.[explore.baseTable ?? explore.name];
            const stamped =
                table?.dbtSourceUuid ??
                (isExploreError(explore)
                    ? (explore as ExploreError & { dbtSourceUuid?: string })
                          .dbtSourceUuid
                    : undefined);
            let sourceUuid: string | undefined;
            if (stamped) sourceUuid = sourceAliases.get(stamped) ?? stamped;
            else if (table?.dbtPackageName)
                sourceUuid = sourcesByPackage.get(table.dbtPackageName);
            if (!sourceUuid || !sourceNames.has(sourceUuid)) return row;
            if (
                stamped === sourceUuid &&
                (!explore.dbtModelIdentity ||
                    explore.dbtModelIdentity.sourceUuid === sourceUuid)
            )
                return row;
            const normalized = {
                ...explore,
                ...(explore.dbtModelIdentity
                    ? {
                          dbtModelIdentity: {
                              ...explore.dbtModelIdentity,
                              sourceUuid,
                              sourceName: sourceNames.get(sourceUuid) ?? null,
                          },
                      }
                    : {}),
                ...(table
                    ? {
                          tables: {
                              ...explore.tables,
                              [explore.baseTable ?? explore.name]: {
                                  ...table,
                                  dbtSourceUuid: sourceUuid,
                                  dbtSourceName: sourceNames.get(sourceUuid),
                              },
                          },
                      }
                    : { dbtSourceUuid: sourceUuid }),
            } as Explore | ExploreError;
            changed.push({ name: row.name, explore: normalized });
            return { ...row, explore: normalized };
        });
        await chunk(changed, 500).reduce(async (previous, rows) => {
            await previous;
            await trx.raw(
                'UPDATE ?? AS cached SET explore = normalized.explore FROM jsonb_to_recordset(?::jsonb) AS normalized(name text, explore jsonb) WHERE cached.project_uuid = ? AND cached.name = normalized.name',
                [CachedExploreTableName, JSON.stringify(rows), projectUuid],
            );
        }, Promise.resolve());
    }
    const existing = await trx(ExploreNameAllocationsTableName)
        .where('project_uuid', projectUuid)
        .select('*');
    const existingOwners = existing.filter(isOwnedExploreNameAllocation);
    const stagedRows = await trx(CachedExploreStagingTableName)
        .where({ project_uuid: projectUuid, save_uuid: saveUuid })
        .select('*');
    const versionKey = (identity: DbtExploreIdentity) =>
        JSON.stringify([
            sourceKey(identity),
            identity.packageName,
            identity.modelName,
        ]);
    const selectedVersions = new Map<string, DbtExploreIdentity>();
    const stagedModels = stagedRows.flatMap(
        ({ explore }: { explore: Explore | ExploreError }) =>
            explore.dbtModelIdentity ? [explore.dbtModelIdentity] : [],
    );
    [...naming.models, ...stagedModels].forEach((identity) => {
        if (identity.version == null) return;
        const key = versionKey(identity);
        const current = selectedVersions.get(key);
        const isLatest = (model: DbtExploreIdentity) =>
            model.latestVersion != null &&
            String(model.version) === String(model.latestVersion);
        if (!current || isLatest(identity) || !isLatest(current))
            selectedVersions.set(key, identity);
    });
    const isVersionOf = (uniqueId: string, selected: DbtExploreIdentity) => {
        if (selected.version == null) return false;
        const version = String(selected.version);
        if (!selected.uniqueId.endsWith(`.v${version}`)) return false;
        const prefix = selected.uniqueId.slice(0, -version.length);
        return uniqueId.startsWith(prefix) && uniqueId.length > prefix.length;
    };
    const selectedIdentity = (identity: DbtExploreIdentity) => {
        const selected = selectedVersions.get(versionKey(identity));
        return selected && isVersionOf(identity.uniqueId, selected)
            ? selected
            : identity;
    };
    const selectedModels = naming.models.filter(
        (identity) => selectedIdentity(identity).uniqueId === identity.uniqueId,
    );
    const stagedByName = new Map<string, Explore | ExploreError>(
        stagedRows.map(({ explore }) => [explore.name, explore]),
    );
    const selectedStaged = stagedRows.filter(
        ({ explore }: { explore: Explore | ExploreError }) => {
            const parent =
                explore.type === ExploreType.PRE_AGGREGATE &&
                explore.preAggregateSource
                    ? stagedByName.get(
                          explore.preAggregateSource.sourceExploreName,
                      )
                    : undefined;
            const identity =
                parent?.dbtModelIdentity ?? explore.dbtModelIdentity;
            return (
                !identity ||
                selectedIdentity(identity).uniqueId === identity.uniqueId
            );
        },
    );
    const generated = selectedStaged.filter(
        ({ explore }) => explore.type === ExploreType.PRE_AGGREGATE,
    );
    const staged = selectedStaged.filter(
        ({ explore }) => explore.type !== ExploreType.PRE_AGGREGATE,
    );
    const allocatedReferences = new Map<string, ReadonlyMap<string, string>>();
    const withGeneratedExplores = (parents: (Explore | ExploreError)[]) => {
        const results = new Map(
            staged.map((row, index) => [row.name, parents[index]]),
        );
        const reservedNames = new Set([
            ...parents.map(({ name }) => name),
            ...existing.map(({ name }) => name),
            ...cached
                .filter(
                    ({ explore }) => explore.type !== ExploreType.PRE_AGGREGATE,
                )
                .map(({ name }) => name),
            ...generated.flatMap(({ explore }) => {
                const source = explore.preAggregateSource;
                const parent = source && results.get(source.sourceExploreName);
                return source && parent
                    ? [
                          getPreAggregateExploreName(
                              parent.name,
                              source.preAggregateName,
                          ),
                      ]
                    : [];
            }),
        ]);
        const generatedError = (
            explore: Explore | ExploreError,
            detail: string,
            parent?: Explore | ExploreError,
        ): ExploreError => {
            const identity =
                parent?.dbtModelIdentity ?? explore.dbtModelIdentity;
            const source = explore.preAggregateSource;
            const sourceName =
                identity?.sourceName ?? identity?.sourceUuid ?? 'primary';
            const errorKey = JSON.stringify([
                identity?.sourceUuid,
                identity?.uniqueId,
                source?.preAggregateName,
                explore.label,
            ]);
            const errorName = (attempt: number) =>
                `__preagg__error__${createHash('sha256').update(`${errorKey}:${attempt}`).digest('hex').slice(0, 8)}`;
            let attempt = 0;
            let name =
                isExploreError(explore) &&
                /^__preagg__error__[0-9a-f]{8}$/.test(explore.name)
                    ? explore.name
                    : errorName(attempt);
            while (reservedNames.has(name)) {
                attempt += 1;
                name = errorName(attempt);
            }
            reservedNames.add(name);
            return {
                name,
                label: explore.label,
                type: ExploreType.PRE_AGGREGATE,
                ...(source && parent
                    ? {
                          preAggregateSource: {
                              ...source,
                              sourceExploreName: parent.name,
                          },
                      }
                    : {}),
                ...(identity
                    ? { dbtModelIdentity: { ...identity, modelName: name } }
                    : {}),
                errors: [
                    {
                        type: InlineErrorType.FIELD_ERROR,
                        message: `Cannot allocate generated explore "${explore.label}" from source "${sourceName}": ${detail}`,
                    },
                ],
            };
        };
        generated.forEach((row) => {
            const { explore }: { explore: Explore | ExploreError } = row;
            const source = explore.preAggregateSource;
            const parent = source && results.get(source.sourceExploreName);
            const references =
                source && allocatedReferences.get(source.sourceExploreName);
            if (!source || !parent || !references) {
                results.set(
                    row.name,
                    generatedError(explore, 'its parent explore is missing.'),
                );
                return;
            }
            const name = getPreAggregateExploreName(
                parent.name,
                source.preAggregateName,
            );
            if ([...results.values()].some((result) => result.name === name)) {
                results.set(
                    row.name,
                    generatedError(
                        explore,
                        `the name "${name}" conflicts with another explore.`,
                        parent,
                    ),
                );
                return;
            }
            const names = new Map(references);
            names.set(explore.name, name);
            Object.entries(explore.tables ?? {}).forEach(
                ([tableName, table]) => {
                    const allocatedTable =
                        references.get(tableName) ?? tableName;
                    Object.keys({
                        ...table.dimensions,
                        ...table.metrics,
                    }).forEach((fieldName) => {
                        for (const suffix of ['', '__sum', '__count']) {
                            names.set(
                                `${tableName}_${fieldName}${suffix}`,
                                `${allocatedTable}_${fieldName}${suffix}`,
                            );
                        }
                    });
                },
            );
            const identity = parent.dbtModelIdentity && {
                ...parent.dbtModelIdentity,
                modelName: getPreAggregateExploreName(
                    parent.dbtModelIdentity.modelName,
                    source.preAggregateName,
                ),
            };
            let result: Explore | ExploreError;
            const errorExplore = [explore, parent].find(isExploreError);
            if (errorExplore) {
                result = {
                    name,
                    label: explore.label,
                    type: ExploreType.PRE_AGGREGATE,
                    preAggregateSource: {
                        ...source,
                        sourceExploreName: parent.name,
                    },
                    dbtModelIdentity: identity,
                    errors: errorExplore.errors,
                };
            } else {
                result = {
                    ...rewriteAllocatedExplore(
                        explore,
                        names,
                        new Set(names.keys()),
                    ),
                    label: explore.label,
                    dbtModelIdentity: identity,
                };
            }
            results.set(row.name, result);
        });
        return selectedStaged.map((row) => results.get(row.name)!);
    };
    const versionOwnerKeys = new Set(
        existingOwners.map((allocation) =>
            ownerKey(allocationIdentity(allocation)),
        ),
    );
    const versionUpdates = existingOwners.flatMap((allocation) => {
        const identity = allocationIdentity(allocation);
        const selected = selectedIdentity(identity);
        if (
            selected.uniqueId === identity.uniqueId ||
            versionOwnerKeys.has(ownerKey(selected))
        )
            return [];
        versionOwnerKeys.add(ownerKey(selected));
        return [{ allocation, selected }];
    });
    await versionUpdates.reduce(async (previous, { allocation, selected }) => {
        await previous;
        await trx(ExploreNameAllocationsTableName)
            .where(
                'explore_name_allocation_uuid',
                allocation.explore_name_allocation_uuid,
            )
            .update({ model_unique_id: selected.uniqueId });
        Object.assign(allocation, { model_unique_id: selected.uniqueId });
    }, Promise.resolve());
    const modelsBySourceAndName = new Map<string, DbtExploreIdentity[]>();
    [...selectedModels, ...existingOwners.map(allocationIdentity)].forEach(
        (model) => {
            const key = JSON.stringify([sourceKey(model), model.modelName]);
            modelsBySourceAndName.set(key, [
                ...(modelsBySourceAndName.get(key) ?? []),
                model,
            ]);
        },
    );
    const candidates = new Map<string, Candidate>();
    const add = (identity: DbtExploreIdentity, reference?: string) => {
        const key = ownerKey(identity);
        const candidate = candidates.get(key) ?? {
            identity,
            references: new Set<string>(),
        };
        if (reference !== undefined) candidate.references.add(reference);
        candidates.set(key, candidate);
    };
    const deferredNameOf = (identity: DbtExploreIdentity) =>
        getDeferredExploreName({
            unique_id: identity.uniqueId,
            lightdash_source_uuid: identity.sourceUuid ?? undefined,
        });
    naming.models.forEach((identity) =>
        add(selectedIdentity(identity), deferredNameOf(identity)),
    );
    const identityOf = (
        explore: Explore | ExploreError,
    ): DbtExploreIdentity => {
        const carriedSourceUuid = carriedSources.get(explore);
        if (explore.dbtModelIdentity)
            return selectedIdentity(
                carriedSourceUuid
                    ? {
                          ...explore.dbtModelIdentity,
                          sourceUuid: carriedSourceUuid,
                          sourceName:
                              sourceNames.get(carriedSourceUuid) ?? null,
                      }
                    : explore.dbtModelIdentity,
            );
        const table = explore.tables?.[explore.baseTable ?? explore.name];
        const sourceUuid =
            carriedSourceUuid ??
            table?.dbtSourceUuid ??
            (explore as { dbtSourceUuid?: string }).dbtSourceUuid ??
            primaryUuid;
        const namespace = carriedSourceUuid
            ? (sourceNames.get(carriedSourceUuid) ?? null)
            : (table?.dbtSourceName ?? sourceNames.get(sourceUuid) ?? null);
        const modelName =
            table && explore.baseTable !== explore.name
                ? explore.name
                : (table?.originalName ??
                  (namespace !== null &&
                  explore.name.startsWith(`${namespace}__`)
                      ? explore.name.slice(namespace.length + 2)
                      : explore.name));
        const matching = modelsBySourceAndName
            .get(JSON.stringify([keyForSource(sourceUuid), modelName]))
            ?.find(
                (model) =>
                    !table?.dbtPackageName ||
                    model.packageName === table.dbtPackageName,
            );
        const packageName =
            table?.dbtPackageName ?? matching?.packageName ?? '';
        return selectedIdentity({
            sourceUuid,
            sourceName: namespace,
            packageName,
            uniqueId:
                table?.dbtModelUniqueId ??
                matching?.uniqueId ??
                `model.${packageName}.${modelName}`,
            modelName,
        });
    };
    const providers = new Map<
        string,
        { identity: DbtExploreIdentity; names: Set<string> }
    >();
    const addProvider = (identity: DbtExploreIdentity, name: string) => {
        const key = ownerKey(identity);
        const provider = providers.get(key) ?? {
            identity,
            names: new Set<string>(),
        };
        provider.names.add(name);
        provider.names.add(
            `${sourceNames.get(identity.sourceUuid ?? primaryUuid) ?? identity.packageName}__${identity.modelName}`,
        );
        providers.set(key, provider);
    };
    existingOwners.forEach((allocation) =>
        addProvider(allocationIdentity(allocation), allocation.name),
    );
    cached.forEach(({ name, explore }) => {
        if (
            !isUserManagedExplore(explore) &&
            explore.type !== ExploreType.PRE_AGGREGATE
        )
            addProvider(identityOf(explore), name);
    });
    staged.forEach(({ explore }: { explore: Explore | ExploreError }) => {
        if (!isUserManagedExplore(explore))
            addProvider(identityOf(explore), explore.name);
    });
    const providersByReference = new Map<string, DbtExploreIdentity[]>();
    const providersByModel = new Map<string, DbtExploreIdentity[]>();
    providers.forEach(({ identity, names }) => {
        names.forEach((name) =>
            providersByReference.set(name, [
                ...(providersByReference.get(name) ?? []),
                identity,
            ]),
        );
        for (const property of ['uniqueId', 'modelName'] as const) {
            const key = JSON.stringify([
                sourceKey(identity),
                property,
                identity[property],
            ]);
            providersByModel.set(key, [
                ...(providersByModel.get(key) ?? []),
                identity,
            ]);
        }
    });
    const unresolvedTables = new Map<
        Explore | ExploreError,
        Map<string, { reference: string; sourceUuid: string; reason: string }>
    >();
    const identityOfTable = (
        explore: Explore | ExploreError,
        name: string,
        table: Explore['tables'][string],
    ): DbtExploreIdentity => {
        const root = identityOf(explore);
        if (name === explore.baseTable)
            return explore.name === name
                ? root
                : identityOf({ ...explore, name, dbtModelIdentity: undefined });
        const fallback = {
            sourceUuid: table.dbtSourceUuid ?? root.sourceUuid,
            sourceName: table.dbtSourceName ?? root.sourceName,
            packageName: table.dbtPackageName ?? root.packageName,
            uniqueId:
                table.dbtModelUniqueId ??
                `model.${table.dbtPackageName ?? root.packageName}.${table.originalName ?? name}`,
            modelName: table.originalName ?? table.name,
        };
        if (
            naming.mode !== 'deploy' ||
            (sources.length === 0 && existingOwners.length === 0)
        )
            return selectedIdentity(fallback);
        const reference = table.canonicalName ?? table.originalName ?? name;
        const unresolved = (reason: string) =>
            new ConflictError(
                `Cannot resolve joined model "${reference}" in explore "${explore.name}": ${reason}`,
            );
        const keepUnresolved = (sourceUuid: string, reason: string) => {
            const tables = unresolvedTables.get(explore) ?? new Map();
            tables.set(name, { reference, sourceUuid, reason });
            unresolvedTables.set(explore, tables);
            return fallback;
        };
        if (
            table.dbtSourceUuid !== undefined &&
            !sourceNames.has(table.dbtSourceUuid)
        ) {
            const reason = `source id "${table.dbtSourceUuid}" is not a source of this project`;
            if (table.dbtModelUniqueId)
                throw unresolved(
                    `${reason}. Project sources: ${[...sourceNames.values()].map((source) => `"${source}"`).join(', ')}. Compile against this project and deploy again.`,
                );
            return keepUnresolved(table.dbtSourceUuid, reason);
        }
        const namedSource = [...sourceNames].find(
            ([, sourceName]) => sourceName === table.dbtSourceName,
        )?.[0];
        const referencedProviders = providersByReference.get(reference) ?? [];
        const sourceUuid =
            table.dbtSourceUuid ??
            namedSource ??
            (referencedProviders.length === 1 && reference.includes('__')
                ? referencedProviders[0].sourceUuid
                : root.sourceUuid) ??
            primaryUuid;
        const sourceName = sourceNames.get(sourceUuid) ?? null;
        const modelName =
            sourceName && fallback.modelName.startsWith(`${sourceName}__`)
                ? fallback.modelName.slice(sourceName.length + 2)
                : fallback.modelName;
        const joinedModelCandidates = (
            providersByModel.get(
                JSON.stringify([
                    keyForSource(sourceUuid),
                    table.dbtModelUniqueId ? 'uniqueId' : 'modelName',
                    table.dbtModelUniqueId ?? modelName,
                ]),
            ) ?? []
        ).filter(
            (identity) =>
                !table.dbtPackageName ||
                identity.packageName === table.dbtPackageName,
        );
        const matching =
            keyForSource(sourceUuid) !== sourceKey(root) &&
            joinedModelCandidates.length > 1
                ? joinedModelCandidates.filter(
                      (identity) => identity.modelName === modelName,
                  )
                : joinedModelCandidates;
        if (
            keyForSource(sourceUuid) !== sourceKey(root) &&
            matching.length !== 1
        ) {
            if (matching.length > 1)
                throw unresolved(
                    `${matching.length} models match in source "${sourceName}": ${matching.map((model) => `"${model.uniqueId}"`).join(', ')}. Point the join at one model.`,
                );
            if (table.dbtModelUniqueId)
                throw unresolved(
                    `source "${sourceName}" has no model with unique id "${table.dbtModelUniqueId}". Deploy source "${sourceName}" with that model first, or remove the join.`,
                );
            return keepUnresolved(
                sourceUuid,
                `source "${sourceName}" has no model "${modelName}"`,
            );
        }
        if (matching.length === 0 && !table.dbtModelUniqueId) return fallback;
        const resolved = selectedIdentity(
            matching.length === 1
                ? matching[0]
                : { ...fallback, sourceUuid, sourceName, modelName },
        );
        Object.assign(table, {
            canonicalName: table.canonicalName ?? table.originalName ?? name,
            dbtSourceUuid: resolved.sourceUuid ?? primaryUuid,
            dbtSourceName: sourceNames.get(resolved.sourceUuid ?? primaryUuid),
            dbtModelUniqueId: resolved.uniqueId,
            dbtPackageName: resolved.packageName,
        });
        return resolved;
    };
    staged.forEach(({ explore }: { explore: Explore | ExploreError }) => {
        const identity = identityOf(explore);
        add(identity, explore.name);
        Object.entries(explore.tables ?? {}).forEach(([name, table]) => {
            if (name === explore.baseTable) {
                add(identityOfTable(explore, name, table), name);
                return;
            }
            if (table.nestedFrom) return;
            const tableIdentity = identityOfTable(explore, name, table);
            if (!table.dbtModelUniqueId) return;
            add(
                tableIdentity,
                table.canonicalName === undefined ||
                    table.canonicalName === name
                    ? name
                    : table.canonicalName,
            );
        });
    });
    // Two staged explores can resolve to one name: the last compiled keeps it, the others publish as errors.
    const resolveNameCollisions = (explores: (Explore | ExploreError)[]) => {
        const compilePosition = (index: number) =>
            naming.stagedPositions?.get(staged[index].name) ?? 0;
        const keptIndexes = new Map<string, number>();
        explores.forEach(({ name }, index) => {
            const current = keptIndexes.get(name);
            if (
                current === undefined ||
                compilePosition(index) >= compilePosition(current)
            )
                keptIndexes.set(name, index);
        });
        const takenNames = new Set([
            ...keptIndexes.keys(),
            ...existing.map(({ name }) => name),
        ]);
        return explores.map((explore, index): Explore | ExploreError => {
            const keptIndex = keptIndexes.get(explore.name);
            if (keptIndex === undefined || keptIndex === index) return explore;
            const identity = identityOf(staged[index].explore);
            const keptIdentity = identityOf(staged[keptIndex].explore);
            const base = `${identity.sourceName ?? identity.packageName}__${identity.modelName}__conflict`;
            let name = boundExploreName(base);
            let suffix = 1;
            while (takenNames.has(name)) {
                name = boundExploreName(`${base}_${suffix}`);
                suffix += 1;
            }
            takenNames.add(name);
            const keptModel =
                keptIdentity.uniqueId === identity.uniqueId
                    ? 'the same model'
                    : keptIdentity.uniqueId;
            // The top-level source stamp keeps this explore when its source later fails to compile.
            const collision: ExploreError & { dbtSourceUuid: string } = {
                name,
                label: explore.label,
                dbtModelIdentity: identity,
                dbtSourceUuid: identity.sourceUuid ?? primaryUuid,
                errors: [
                    {
                        type: InlineErrorType.EXPLORE_NAME_COLLISION,
                        message: `This explore from ${identity.uniqueId} cannot use the name "${explore.name}" because another explore from ${keptModel} uses it. Rename the model or the meta.explores entry, then refresh or deploy again.`,
                    },
                ],
            };
            return collision;
        });
    };
    const writeStaged = async (explores: (Explore | ExploreError)[]) => {
        const rows = selectedStaged.map((row, index) => ({
            ...row,
            name: explores[index].name,
            table_names: Object.keys(explores[index].tables ?? {}),
            explore: JSON.stringify(explores[index]),
        }));
        await trx(CachedExploreStagingTableName)
            .where({ project_uuid: projectUuid, save_uuid: saveUuid })
            .delete();
        await chunk(rows, 500).reduce(async (previous, batch) => {
            await previous;
            await trx(CachedExploreStagingTableName).insert(batch);
        }, Promise.resolve());
    };
    if (sources.length === 0 && existing.length === 0) {
        const deferredModelNames = new Map(
            naming.models.map(
                (identity) =>
                    [deferredNameOf(identity), identity.modelName] as const,
            ),
        );
        const explores = staged.map((row) => {
            const explore = row.explore as Explore | ExploreError;
            const names = new Map<string, string>();
            Object.values(explore.tables ?? {}).forEach((table) =>
                mapLineageNames(table, deferredModelNames, names),
            );
            names.set(explore.name, identityOf(explore).modelName);
            Object.entries(explore.tables ?? {}).forEach(([name, table]) => {
                if (
                    table.canonicalName !== undefined &&
                    table.canonicalName !== name
                )
                    names.set(
                        table.canonicalName,
                        table.originalName ?? table.canonicalName,
                    );
                else names.set(name, table.originalName ?? name);
            });
            allocatedReferences.set(explore.name, names);
            return rewriteAllocatedExplore(explore, names);
        });
        const published = withGeneratedExplores(
            resolveNameCollisions(explores),
        );
        await writeStaged(published);
        return {
            names: published.map((explore) => explore.name),
            explores: published,
            warnings: [],
            activeSourceUuids: [...sourceNames.keys()],
        };
    }
    const byName = new Map(
        existing.map((allocation) => [allocation.name, allocation]),
    );
    const byOwner = new Map(
        existingOwners.map((allocation) => [
            ownerKey(allocationIdentity(allocation)),
            allocation,
        ]),
    );
    const pending: Omit<
        DbExploreNameAllocation,
        'explore_name_allocation_uuid'
    >[] = [];
    const claim = (identity: DbtExploreIdentity, name: string) => {
        const allocation: Omit<
            DbOwnedExploreNameAllocation,
            'explore_name_allocation_uuid'
        > = {
            project_uuid: projectUuid,
            name,
            source_key: sourceKey(identity),
            source_name: identity.sourceName,
            package_name: identity.packageName,
            model_unique_id: identity.uniqueId,
            model_name: identity.modelName,
            is_reserved: false,
        };
        pending.push(allocation);
        const row = { ...allocation, explore_name_allocation_uuid: '' };
        byName.set(name, row);
        byOwner.set(ownerKey(identity), row);
        return row;
    };
    cached.forEach(
        ({
            name,
            explore,
        }: {
            name: string;
            explore: Explore | ExploreError;
        }) => {
            if (
                isUserManagedExplore(explore) ||
                explore.type === ExploreType.PRE_AGGREGATE
            )
                return;
            if (
                isExploreError(explore) &&
                explore.errors.some(
                    (error) =>
                        error.type === InlineErrorType.EXPLORE_NAME_COLLISION,
                )
            )
                return;
            const identity = identityOf(explore);
            if (!byName.has(name) && !byOwner.has(ownerKey(identity)))
                claim(identity, name);
        },
    );
    const legacyPrimaryCandidates =
        existing.length === 0 &&
        cached.some(
            ({ explore, warehouse_connection_uuid }) =>
                !isUserManagedExplore(explore) &&
                !isExploreError(explore) &&
                warehouse_connection_uuid === null &&
                explore.tables[explore.baseTable]?.dbtSourceUuid === undefined,
        )
            ? new Set(await getLegacyPrimaryExploreNames(trx, projectUuid))
            : new Set<string>();
    const legacyPrimaryNames = cached
        .filter(({ name, explore, warehouse_connection_uuid }) => {
            if (isUserManagedExplore(explore) || isExploreError(explore))
                return false;
            const table = explore.tables[explore.baseTable];
            return (
                warehouse_connection_uuid === null &&
                (legacyPrimaryCandidates.has(name) ||
                    existingOwners.some(
                        (allocation) =>
                            allocation.name === name &&
                            allocation.source_key === 'primary',
                    )) &&
                table !== undefined &&
                table.dbtSourceUuid === undefined &&
                sourceKey(identityOf(explore)) === 'primary'
            );
        })
        .map(({ name }) => name);
    if (!naming.sourceMapping && legacyPrimaryNames.length > 0)
        await trx(CachedExploreTableName)
            .where('project_uuid', projectUuid)
            .whereIn('name', legacyPrimaryNames)
            .update({
                explore: trx.raw(
                    `jsonb_set(
                        jsonb_set(explore, ARRAY['tables', explore->>'baseTable', 'dbtSourceUuid'], to_jsonb(?::text)),
                        ARRAY['tables', explore->>'baseTable', 'dbtSourceName'], to_jsonb(?::text)
                    )`,
                    [primaryUuid, sourceNames.get(primaryUuid)],
                ),
            });
    const refreshed = new Set(
        naming.refreshedSourceUuids.map((uuid) =>
            uuid === primaryUuid ? 'primary' : uuid,
        ),
    );
    const stale = [...byOwner].filter(
        ([key, allocation]) =>
            (allocation.source_key !== 'primary' &&
                !sourceNames.has(allocation.source_key)) ||
            (refreshed.has(allocation.source_key) && !candidates.has(key)),
    );
    for (const [key, allocation] of stale) {
        byName.delete(allocation.name);
        byOwner.delete(key);
    }
    if (stale.length > 0)
        await trx(ExploreNameAllocationsTableName)
            .where('project_uuid', projectUuid)
            .whereIn(
                'name',
                stale.map(([, allocation]) => allocation.name),
            )
            .delete();
    const savedModels = [...byOwner].map(([key, allocation]) => ({
        ownerKey: key,
        sourceKey: allocation.source_key,
        modelName: boundExploreName(allocation.model_name),
    }));
    const blocked = new Map<string, string>();
    const warnings: string[] = [];
    const warningsByOwner = new Map<string, string>();
    const plan = planExploreNameClaims({
        candidates: [...candidates].map(([key, { identity }]) => ({
            ownerKey: key,
            sourceKey: sourceKey(identity),
            modelName: boundExploreName(identity.modelName),
        })),
        savedModels,
        allocations: [...byName.values()].map((allocation) => ({
            name: allocation.name,
            ownerKey: isOwnedExploreNameAllocation(allocation)
                ? ownerKey(allocationIdentity(allocation))
                : null,
        })),
    });
    plan.reservations.forEach((name) => {
        const reservation = {
            project_uuid: projectUuid,
            name,
            source_key: '__reserved__',
            source_name: null,
            package_name: '__reserved__',
            model_unique_id: '__reserved__',
            model_name: name,
            is_reserved: true,
        };
        pending.push(reservation);
        byName.set(name, { ...reservation, explore_name_allocation_uuid: '' });
    });
    plan.plainClaims.forEach(({ ownerKey: key, name }) => {
        claim(candidates.get(key)!.identity, name);
    });
    const ownerDescription = (allocation: DbOwnedExploreNameAllocation) =>
        `model "${allocation.model_name}" from ${allocation.source_name === null ? 'package' : 'source'} "${allocation.source_name ?? allocation.package_name}" (${allocation.model_unique_id})`;
    for (const [key, { identity }] of candidates) {
        if (!byOwner.has(key)) {
            const namespace = identity.sourceName ?? identity.packageName;
            const qualified = boundExploreName(
                `${namespace}__${identity.modelName}`,
            );
            const qualifiedOwner = byName.get(qualified);
            if (qualifiedOwner) {
                const reason = isOwnedExploreNameAllocation(qualifiedOwner)
                    ? `it is owned by ${ownerDescription(qualifiedOwner)}`
                    : 'the plain name is reserved because of an unresolved collision';
                const message = `Model "${identity.modelName}" (${identity.uniqueId}) cannot use explore name "${qualified}" because ${reason}. Rename the source, package or model and deploy again.`;
                if (naming.mode === 'deploy') throw new ConflictError(message);
                blocked.set(key, message);
            } else {
                claim(identity, qualified);
            }
        }
    }
    const qualifiedNamesByModel = new Map<string, Set<string>>();
    byOwner.forEach((allocation) => {
        const names =
            qualifiedNamesByModel.get(allocation.model_name) ??
            new Set<string>();
        names.add(allocation.name);
        qualifiedNamesByModel.set(allocation.model_name, names);
    });
    for (const [key, { identity }] of candidates) {
        const bareOwner = byName.get(identity.modelName);
        const allocation = byOwner.get(key);
        if (
            allocation &&
            allocation.name !== identity.modelName &&
            bareOwner &&
            isOwnedExploreNameAllocation(bareOwner) &&
            ownerKey(allocationIdentity(bareOwner)) !== key
        ) {
            const warning = `Model "${identity.modelName}" (${identity.uniqueId}) is assigned explore name "${allocation.name}" because "${identity.modelName}" is owned by ${ownerDescription(bareOwner)}.`;
            warnings.push(warning);
            warningsByOwner.set(key, warning);
        } else if (
            allocation &&
            allocation.name !== identity.modelName &&
            bareOwner?.is_reserved
        ) {
            const qualifiedNames = [
                ...(qualifiedNamesByModel.get(identity.modelName) ?? []),
            ].sort();
            const warning = `Model "${identity.modelName}" (${identity.uniqueId}) is assigned explore name "${allocation.name}". The plain name "${identity.modelName}" is reserved because of an unresolved collision. Qualified explore names: ${qualifiedNames.map((name) => `"${name}"`).join(', ')}.`;
            warnings.push(warning);
            warningsByOwner.set(key, warning);
        }
    }
    const rows = pending.filter((allocation) => {
        if (allocation.is_reserved) return true;
        return (
            byOwner.get(
                ownerKey(
                    allocationIdentity({
                        ...allocation,
                        is_reserved: false,
                        explore_name_allocation_uuid: '',
                    }),
                ),
            )?.name === allocation.name
        );
    });
    await chunk(rows, 500).reduce(async (previous, batch) => {
        await previous;
        await trx(ExploreNameAllocationsTableName).insert(batch);
    }, Promise.resolve());
    const errorNames = new Map<string, string>();
    for (const [key] of blocked) {
        const { identity } = candidates.get(key)!;
        const base = `${identity.sourceName ?? identity.packageName}__${identity.modelName}__conflict`;
        let name = boundExploreName(base);
        let suffix = 1;
        while (byName.has(name) || [...errorNames.values()].includes(name)) {
            name = boundExploreName(`${base}_${suffix}`);
            suffix += 1;
        }
        errorNames.set(key, name);
    }
    const referenceNames = new Map<string, string>();
    candidates.forEach((candidate, key) => {
        const assigned = byOwner.get(key)?.name ?? errorNames.get(key);
        if (assigned)
            candidate.references.forEach((reference) =>
                referenceNames.set(reference, assigned),
            );
    });
    const joinedWarnings = new Map<Explore | ExploreError, string[]>();
    unresolvedTables.forEach((tables, explore) => {
        const messages: string[] = [];
        tables.forEach(({ reference, sourceUuid, reason }, name) => {
            for (const usedName of new Set([name, reference])) {
                const allocation =
                    byName.get(usedName) ??
                    existing.find((row) => row.name === usedName);
                const provider = providersByReference.get(usedName)?.[0];
                let usage: string | undefined;
                if (allocation)
                    usage = isOwnedExploreNameAllocation(allocation)
                        ? `is owned by ${ownerDescription(allocation)}`
                        : 'is reserved because of an unresolved collision';
                else if (provider)
                    usage = `refers to model "${provider.modelName}" from source "${provider.sourceName}" (${provider.uniqueId})`;
                else if (referenceNames.has(usedName))
                    usage = `refers to explore "${referenceNames.get(usedName)}"`;
                if (usage)
                    throw new ConflictError(
                        `Cannot resolve joined model "${reference}" in explore "${explore.name}": name "${usedName}" ${usage}. Rename the join alias.`,
                    );
            }
            const warning = `Joined table "${name}" in explore "${explore.name}" claims dbt source "${sourceNames.get(sourceUuid) ?? sourceUuid}", but ${reason}. The table keeps the name "${name}" and is not linked to a dbt model. If "${name}" is a dbt model, deploy the source that owns it and deploy again.`;
            warnings.push(warning);
            messages.push(warning);
        });
        joinedWarnings.set(explore, messages);
    });
    const rewritten = staged.map((row) => {
        const explore = row.explore as Explore | ExploreError;
        const identity = identityOf(explore);
        const names = new Map<string, string>();
        const ownKey = ownerKey(identity);
        const assigned = byOwner.get(ownKey)?.name ?? errorNames.get(ownKey)!;
        let conflict = blocked.get(ownKey);
        names.set(explore.name, assigned);
        Object.entries(explore.tables ?? {}).forEach(([name, table]) => {
            mapLineageNames(table, referenceNames, names);
            if (table.nestedFrom) return;
            const tableIdentity = identityOfTable(explore, name, table);
            if (unresolvedTables.get(explore)?.has(name)) return;
            const tableOwnerKey = ownerKey(tableIdentity);
            conflict ??= blocked.get(tableOwnerKey);
            const allocation = byOwner.get(tableOwnerKey);
            if (
                allocation &&
                (name === explore.baseTable ||
                    table.canonicalName === undefined ||
                    table.canonicalName === name)
            )
                names.set(name, allocation.name);
            if (table.canonicalName && allocation)
                names.set(table.canonicalName, allocation.name);
        });
        unresolvedTables.get(explore)?.forEach(({ reference }, name) => {
            names.set(name, name);
            names.set(reference, reference);
        });
        allocatedReferences.set(explore.name, names);
        let result: Explore | ExploreError = conflict
            ? {
                  name: assigned,
                  label: explore.label,
                  dbtModelIdentity: identity,
                  errors: [
                      {
                          type: InlineErrorType.EXPLORE_NAME_COLLISION,
                          message: conflict,
                      },
                  ],
              }
            : rewriteAllocatedExplore(explore, names);
        const warning = warningsByOwner.get(ownKey);
        if (warning && !('errors' in result))
            result = {
                ...result,
                warnings: [
                    ...(result.warnings ?? []),
                    {
                        type: InlineErrorType.EXPLORE_NAME_COLLISION,
                        message: warning,
                    },
                ],
            };
        if (!isExploreError(result)) {
            const { tables } = result;
            unresolvedTables.get(explore)?.forEach((_, name) => {
                const originalName = explore.tables?.[name].originalName;
                if (originalName !== undefined)
                    tables[name].originalName = originalName;
            });
            const messages = joinedWarnings.get(explore) ?? [];
            if (messages.length > 0)
                result = {
                    ...result,
                    warnings: [
                        ...(result.warnings ?? []),
                        ...messages.map((message) => ({
                            type: InlineErrorType.MISSING_TABLE,
                            message,
                        })),
                    ],
                };
        }
        return result;
    });
    const published = withGeneratedExplores(resolveNameCollisions(rewritten));
    await writeStaged(published);
    return {
        names: published.map((explore) => explore.name),
        explores: published,
        warnings,
        activeSourceUuids: [...sourceNames.keys()],
    };
};
