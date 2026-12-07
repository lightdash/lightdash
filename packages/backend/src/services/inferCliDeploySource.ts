import {
    getWarehouseLocation,
    isExploreError,
    isUserManagedExplore,
    ParameterError,
    type Explore,
    type ExploreError,
} from '@lightdash/common';
import { type DbtSourceRefCatalogModel } from '../models/DbtSourceRefCatalogModel';
import { type ProjectDbtSourcesModel } from '../models/ProjectDbtSourcesModel';
import { resolveNamedCachedExploreSources } from '../models/ProjectModel/cachedExploreSource';
import { type ProjectModel } from '../models/ProjectModel/ProjectModel';
import { type WarehouseConnectionModel } from '../models/WarehouseConnectionModel/WarehouseConnectionModel';
import {
    cliDeployConflictError,
    defaultDeployAdvice,
    modelSourcesDeployAdvice,
    withCliSourcesDeployAdvice,
} from '../utils/cliDeployError';
import { type CliDeploySelection } from './cliDeploy';
import { isCliDeployedSource } from './cliDeployedSource';
import { type ModelSourceCompileState } from './modelSourceCompile';

type InferenceModels = {
    projectModel: Pick<
        ProjectModel,
        | 'getDbtSourceIdentity'
        | 'getAllExploresFromCache'
        | 'getLegacyPrimaryExploreNames'
        | 'getWarehouseCredentialsForBinding'
        | 'getPrimaryDbtSourceBinding'
    >;
    projectDbtSourcesModel: Pick<
        ProjectDbtSourcesModel,
        'getSourcesWithBindings'
    >;
    dbtSourceRefCatalogModel: Pick<DbtSourceRefCatalogModel, 'getProjectNames'>;
    warehouseConnectionModel: Pick<
        WarehouseConnectionModel,
        'getProject' | 'getCredentials'
    >;
    loadCompileState?: () => Promise<ModelSourceCompileState>;
    isIndividualDbtSourceCompileEnabled?: () => Promise<boolean>;
    canRecoverLegacyOwnership?: () => Promise<boolean>;
};

export type ResolvedCliDeploySource = {
    sourceUuid: string;
    method:
        | 'package_match'
        | 'overlap_tiebreak'
        | 'database_tiebreak'
        | 'explicit';
    explores: (Explore | ExploreError)[];
    droppedExploreCount: number;
    legacyOwners?: ReadonlyMap<string, string>;
};

const baseTable = (explore: Explore | ExploreError) =>
    explore.tables?.[explore.baseTable ?? explore.name];

const cachedSourceUuid = (explore: Explore | ExploreError) =>
    baseTable(explore)?.dbtSourceUuid ??
    (isExploreError(explore)
        ? (explore as ExploreError & { dbtSourceUuid?: string }).dbtSourceUuid
        : undefined);

type LegacySourceModels = {
    projectModel: Pick<
        ProjectModel,
        'getAllExploresFromCache' | 'getDbtSourceIdentity'
    >;
    projectDbtSourcesModel: Pick<
        ProjectDbtSourcesModel,
        'getSourcesWithBindings'
    >;
};

const resolveLegacyOwners = (
    cached: readonly (Explore | ExploreError)[],
    primary: { dbtSourceUuid: string; dbtSourceName: string },
    sources: readonly { projectDbtSourceUuid: string; name: string }[],
) =>
    resolveNamedCachedExploreSources(
        cached.map((explore) => ({
            name: explore.name,
            sourceUuid: cachedSourceUuid(explore) ?? null,
            sourceName: baseTable(explore)?.dbtSourceName ?? null,
            packageName: baseTable(explore)?.dbtPackageName ?? null,
        })),
        new Map([
            [primary.dbtSourceUuid, primary.dbtSourceName],
            ...sources.map(
                (source) => [source.projectDbtSourceUuid, source.name] as const,
            ),
        ]),
        { inferPackagesFromExplores: true },
    );

export const resolveLegacyPrimaryPartialDeploy = async (
    { projectModel, projectDbtSourcesModel }: LegacySourceModels,
    projectUuid: string,
    explores: readonly (Explore | ExploreError)[],
) => {
    if (explores.length === 0) return null;
    const [primary, sources, cachedExplores] = await Promise.all([
        projectModel.getDbtSourceIdentity(projectUuid),
        projectDbtSourcesModel.getSourcesWithBindings(projectUuid),
        projectModel.getAllExploresFromCache(projectUuid),
    ]);
    const cached = Object.values(cachedExplores).filter(
        (explore) => !isUserManagedExplore(explore),
    );
    const owners = resolveLegacyOwners(cached, primary, sources);
    const savedExplores = new Map(
        cached.map((explore) => [explore.name, explore]),
    );
    if (
        owners.size !== cached.length ||
        explores.some((explore) => {
            const saved = savedExplores.get(explore.name);
            const incomingTable = baseTable(explore);
            const savedTable = saved && baseTable(saved);
            return (
                owners.get(explore.name) !== primary.dbtSourceUuid ||
                !incomingTable?.dbtPackageName ||
                savedTable?.dbtPackageName !== incomingTable.dbtPackageName ||
                (savedTable.originalName ?? savedTable.name) !==
                    (incomingTable.originalName ?? incomingTable.name)
            );
        })
    )
        return cached.some((explore) => !cachedSourceUuid(explore))
            ? 'needs_full_deploy'
            : null;
    return { primary, owners };
};

export const inferCliDeploySource = async (
    models: InferenceModels,
    args: {
        projectUuid: string;
        explores: (Explore | ExploreError)[];
        dbtModelNames: string[] | undefined;
        cliDeploy: CliDeploySelection;
    },
): Promise<ResolvedCliDeploySource> => {
    const { projectUuid, explores, dbtModelNames, cliDeploy } = args;
    const identity =
        await models.projectModel.getDbtSourceIdentity(projectUuid);
    const sources =
        await models.projectDbtSourcesModel.getSourcesWithBindings(projectUuid);
    const sourceNames = [
        identity.dbtSourceName,
        ...sources.map((source) => source.name),
    ];
    const sourceUuids = new Set([
        identity.dbtSourceUuid,
        ...sources.map((source) => source.projectDbtSourceUuid),
    ]);
    const cliSourceNamesToAdvise = async (): Promise<string[]> => {
        const cliSourceNames = sources
            .filter(isCliDeployedSource)
            .map((source) => source.name);
        return cliSourceNames.length > 0 &&
            (await models.isIndividualDbtSourceCompileEnabled?.())
            ? cliSourceNames
            : [];
    };
    const conflictError = async (reason: string) => {
        const modelSources =
            (await models.loadCompileState?.()) === 'model_sources';
        const advice = withCliSourcesDeployAdvice(
            modelSources ? modelSourcesDeployAdvice : defaultDeployAdvice,
            await cliSourceNamesToAdvise(),
        );
        return cliDeployConflictError(
            reason,
            modelSources ? sources.map((source) => source.name) : sourceNames,
            advice,
        );
    };
    const explicitSourceUuid = cliDeploy.sourceUuid;
    if (explicitSourceUuid !== null && !sourceUuids.has(explicitSourceUuid)) {
        throw new ParameterError(
            'The selected dbt source does not belong to this project.',
        );
    }
    const firstSourceBinding = async (): Promise<string | null> => {
        const binding =
            await models.projectModel.getPrimaryDbtSourceBinding(projectUuid);
        return binding !== null &&
            (await models.isIndividualDbtSourceCompileEnabled?.())
            ? binding
            : null;
    };
    const sourceName = (sourceUuid: string): string =>
        sourceUuid === identity.dbtSourceUuid
            ? identity.dbtSourceName
            : (sources.find(
                  (source) => source.projectDbtSourceUuid === sourceUuid,
              )?.name ?? 'unknown source');
    const cached = Object.values(
        await models.projectModel.getAllExploresFromCache(projectUuid),
    ).filter((explore) => !isUserManagedExplore(explore));
    const hasUnstamped = cached.some(
        (explore) => cachedSourceUuid(explore) === undefined,
    );
    const namedOwners =
        hasUnstamped && models.canRecoverLegacyOwnership
            ? resolveLegacyOwners(cached, identity, sources)
            : null;
    const legacyOwners =
        namedOwners?.size === cached.length &&
        cached.some(
            (explore) =>
                !cachedSourceUuid(explore) &&
                namedOwners.get(explore.name) === identity.dbtSourceUuid,
        ) &&
        (await models.canRecoverLegacyOwnership?.())
            ? namedOwners
            : undefined;
    const legacyPrimaryNames =
        hasUnstamped && !legacyOwners
            ? new Set(
                  await models.projectModel.getLegacyPrimaryExploreNames(
                      projectUuid,
                  ),
              )
            : new Set<string>();
    const sourceOf = (explore: Explore | ExploreError) =>
        cachedSourceUuid(explore) ??
        legacyOwners?.get(explore.name) ??
        (legacyPrimaryNames.has(explore.name)
            ? identity.dbtSourceUuid
            : undefined);
    if (
        explicitSourceUuid !== null &&
        cached.some(
            (explore) =>
                !isExploreError(explore) &&
                !sourceUuids.has(sourceOf(explore) ?? ''),
        )
    ) {
        throw await conflictError(
            'the saved explores do not identify their dbt source; refresh the project in Lightdash',
        );
    }
    const packages = new Map<string, Set<string>>();
    const addPackage = (packageName: string, sourceUuid: string) => {
        if (!sourceUuids.has(sourceUuid)) return;
        const owners = packages.get(packageName) ?? new Set<string>();
        owners.add(sourceUuid);
        packages.set(packageName, owners);
    };
    cached.forEach((explore) => {
        const table = baseTable(explore);
        const sourceUuid = sourceOf(explore);
        if (table?.dbtPackageName && sourceUuid) {
            addPackage(table.dbtPackageName, sourceUuid);
        }
    });
    const catalogNames =
        await models.dbtSourceRefCatalogModel.getProjectNames(projectUuid);
    catalogNames.forEach((row) => {
        addPackage(row.project_name, row.dbt_source_uuid);
    });
    const infer = async (): Promise<
        | {
              sourceUuid: string;
              method: Exclude<ResolvedCliDeploySource['method'], 'explicit'>;
          }
        | { reason: string }
    > => {
        const cannotInfer = (reason: string) => ({ reason });
        const successful = explores.filter(
            (explore) => !isExploreError(explore),
        );
        if (explores.length === 0)
            return cannotInfer(
                'the upload contains no explores; compile the dbt project and deploy again',
            );
        if (successful.length === 0)
            return cannotInfer(
                'none of the uploaded explores compiled successfully; fix the compile errors and deploy again',
            );
        if (successful.some((explore) => !baseTable(explore)?.dbtPackageName)) {
            return cannotInfer(
                'the uploaded explores carry no dbt project name; update the Lightdash CLI',
            );
        }
        if (
            explicitSourceUuid === null &&
            cached.some((explore) => !sourceUuids.has(sourceOf(explore) ?? ''))
        ) {
            return cannotInfer(
                'the saved explores do not identify their dbt source; refresh the project in Lightdash',
            );
        }
        const mapped = successful.filter((explore) =>
            packages.has(baseTable(explore)!.dbtPackageName!),
        );
        if (mapped.length === 0) {
            const uploadedPackages = [
                ...new Set(
                    successful.map(
                        (explore) => baseTable(explore)!.dbtPackageName!,
                    ),
                ),
            ];
            return cannotInfer(
                `no source in this project provides the dbt project ${uploadedPackages.join(', ')}`,
            );
        }
        const uploadedPackages = new Set(
            mapped.map((explore) => baseTable(explore)!.dbtPackageName!),
        );
        if (
            dbtModelNames !== undefined &&
            [...uploadedPackages].some(
                (packageName) =>
                    !dbtModelNames.some((name) =>
                        name.startsWith(`${packageName}__`),
                    ),
            )
        ) {
            return cannotInfer(
                'the explores and the model list disagree; run the deploy again',
            );
        }
        let candidates = [...sourceUuids].filter((sourceUuid) =>
            [...uploadedPackages].every((packageName) =>
                packages.get(packageName)!.has(sourceUuid),
            ),
        );
        if (candidates.length === 0)
            return cannotInfer(
                `the upload contains models from several sources (${[...uploadedPackages].join(', ')})`,
            );
        let method: Exclude<ResolvedCliDeploySource['method'], 'explicit'> =
            'package_match';
        if (candidates.length > 1) {
            const names = new Set(mapped.map((explore) => explore.name));
            const overlap = candidates.filter((sourceUuid) => {
                const cachedNames = new Set(
                    cached
                        .filter((explore) => sourceOf(explore) === sourceUuid)
                        .map((explore) => explore.name),
                );
                return (
                    [...names].filter((name) => cachedNames.has(name)).length /
                        names.size >=
                    0.9
                );
            });
            if (overlap.length > 0) candidates = overlap;
            if (candidates.length === 1) method = 'overlap_tiebreak';
        }
        if (candidates.length > 1) {
            const candidateNames = candidates.map((sourceUuid) =>
                sourceUuid === identity.dbtSourceUuid
                    ? identity.dbtSourceName
                    : sources.find(
                          (source) =>
                              source.projectDbtSourceUuid === sourceUuid,
                      )!.name,
            );
            const providerNames =
                candidateNames.length === 2
                    ? candidateNames.join(' and ')
                    : `${candidateNames.slice(0, -1).join(', ')} and ${candidateNames.at(-1)}`;
            const ambiguousReason = `sources ${providerNames} ${candidateNames.length === 2 ? 'both' : 'all'} provide ${[...uploadedPackages].join(', ')}, and ${cliDeploy.target ? `the dbt target database ${cliDeploy.target.database} does not pick one` : 'the deploy did not send a dbt target database'}`;
            const databases = new Set(
                mapped
                    .map((explore) => baseTable(explore)?.database)
                    .filter(Boolean),
            );
            if (cliDeploy.target) databases.add(cliDeploy.target.database);
            if (databases.size === 0) return cannotInfer(ambiguousReason);
            if (databases.size > 1)
                return cannotInfer(
                    cliDeploy.target
                        ? 'the explores and the dbt target name different databases; run the deploy again'
                        : 'the uploaded explores name several databases; run the deploy again',
                );
            const [database] = databases;
            const matching = await Promise.all(
                candidates.map(async (sourceUuid) => {
                    const source = sources.find(
                        (candidate) =>
                            candidate.projectDbtSourceUuid === sourceUuid,
                    );
                    let sourceDatabase = source?.warehouseLocation.database;
                    if (!sourceDatabase) {
                        const warehouseConnectionUuid =
                            sourceUuid === identity.dbtSourceUuid
                                ? await firstSourceBinding()
                                : source?.warehouseConnectionUuid;
                        const credentials = warehouseConnectionUuid
                            ? await models.warehouseConnectionModel.getCredentials(
                                  await models.warehouseConnectionModel.getProject(
                                      projectUuid,
                                  ),
                                  warehouseConnectionUuid,
                              )
                            : await models.projectModel.getWarehouseCredentialsForBinding(
                                  projectUuid,
                                  { kind: 'original' },
                              );
                        const location = getWarehouseLocation(credentials);
                        sourceDatabase = location.database ?? location.schema;
                    }
                    return sourceDatabase === database ? sourceUuid : null;
                }),
            );
            candidates = matching.filter(
                (sourceUuid): sourceUuid is string => sourceUuid !== null,
            );
            method = 'database_tiebreak';
            if (candidates.length !== 1) return cannotInfer(ambiguousReason);
        }
        return { sourceUuid: candidates[0], method };
    };
    const inferred = await infer();
    if (
        'reason' in inferred &&
        (explicitSourceUuid === null ||
            (explicitSourceUuid === identity.dbtSourceUuid &&
                (await models.loadCompileState?.()) === 'model_sources'))
    ) {
        throw await conflictError(inferred.reason);
    }
    if (
        !('reason' in inferred) &&
        explicitSourceUuid !== null &&
        explicitSourceUuid !== inferred.sourceUuid
    ) {
        throw await conflictError(
            `the deploy named source ${sourceName(explicitSourceUuid)}, but the uploaded explores belong to source ${sourceName(inferred.sourceUuid)}`,
        );
    }
    const { sourceUuid, method } =
        'reason' in inferred
            ? { sourceUuid: explicitSourceUuid!, method: 'explicit' as const }
            : inferred;
    if (legacyOwners && sourceUuid !== identity.dbtSourceUuid)
        throw await conflictError(
            'the saved explores do not identify their dbt source; refresh the project in Lightdash',
        );
    const cachedByName = new Map(
        cached.map((explore) => [explore.name, explore]),
    );
    const kept = explores.filter((explore) => {
        const packageName = baseTable(explore)?.dbtPackageName;
        const owners = packageName ? packages.get(packageName) : undefined;
        if (owners && !owners.has(sourceUuid)) return false;
        const existing = cachedByName.get(explore.name);
        const existingSource = existing ? sourceOf(existing) : undefined;
        return !(
            isExploreError(explore) &&
            existingSource &&
            existingSource !== sourceUuid
        );
    });
    if (explores.length > 0 && kept.length === 0) {
        throw await conflictError(
            `the upload contains no models for source ${sourceName(sourceUuid)}`,
        );
    }
    return {
        sourceUuid,
        method,
        explores: kept,
        droppedExploreCount: explores.length - kept.length,
        ...(legacyOwners && { legacyOwners }),
    };
};
