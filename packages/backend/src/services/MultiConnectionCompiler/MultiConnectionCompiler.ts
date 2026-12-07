import {
    assertValidDbtManifestIdentifiers,
    boundExploreName,
    compilationSourceStatuses,
    getDeferredExploreName,
    getErrorMessage,
    getModelsFromManifest,
    InlineErrorType,
    isExploreError,
    ParameterError,
    withUniqueLightdashYamlProjectNames,
    type CompilationHistoryReport,
    type CompileJobSkippedSource,
    type CreateWarehouseCredentials,
    type DbtManifest,
    type Explore,
    type ExploreError,
    type LightdashProjectConfig,
    type PlainExploreNameOwners,
    type PrefixedExploreNames,
    type SupportedDbtVersions,
    type WarehouseCatalog,
} from '@lightdash/common';
import { promisify } from 'node:util';
import { gzip } from 'node:zlib';
import { LightdashAnalytics } from '../../analytics/LightdashAnalytics';
import { DbtSourceError } from '../../dbt/DbtSourceError';
import Logger from '../../logging/logger';
import {
    type BoundProjectDbtSource,
    type ProjectDbtSourcesModel,
} from '../../models/ProjectDbtSourcesModel';
import {
    getExploreIdentities,
    type ExploreNaming,
} from '../../models/ProjectModel/exploreNameAllocation';
import {
    type BoundExplore,
    type MultiConnectionCarry,
    type ProjectModel,
    type StagedExploreWriteCheck,
} from '../../models/ProjectModel/ProjectModel';
import { type WarehouseConnectionCompileModel } from '../../models/WarehouseConnectionCompileModel/WarehouseConnectionCompileModel';
import {
    compileGroupAvailability,
    ManifestCollisionError,
    mergeCompileGroupManifests,
    planCompileGroups,
    withSingleSourceName,
    type CompilableDbtSource,
    type CompileGroupPlan,
    type SourceManifest,
} from '../../projectAdapters/CompileGroup';
import { type DbtBaseProjectAdapter } from '../../projectAdapters/dbtBaseProjectAdapter';
import { DbtManifestProjectAdapter } from '../../projectAdapters/dbtManifestProjectAdapter';
import { DbtSourceSetProjectAdapter } from '../../projectAdapters/dbtSourceSetProjectAdapter';
import {
    CompileSecretValues,
    isFatalSourceFailure,
    SourceFailureIsolation,
    validateDbtSourceManifest,
} from '../../projectAdapters/sourceFailureIsolation';
import { SourceProjectFilesRegistry } from '../../projectAdapters/sourceProjectFiles';
import { markCompilePublished } from '../../scheduler/compileShutdown';
import {
    type CachedWarehouse,
    type DbtManifestFetchResult,
    type TrackingParams,
} from '../../types';
import { type CompiledSourceSet } from '../../utils/ExploreCompilationSummary';
import { runWithConcurrency } from '../../utils/runWithConcurrency';
import {
    getCliDeployDestinations,
    resolveCliDeployDestination,
    stampCliDeployExplore,
} from '../cliDeploy';
import {
    listUnlistedProjectSources,
    splitCliDeployedSources,
} from '../cliDeployedSource';
import { projectMergedManifest } from '../ProjectService/projectMergedManifest';
import { keepsSourceWithUnreadProjectConfig } from '../unreadSourceProjectConfig';
import { type ConnectionContext } from '../WarehouseClientFactory/ConnectionContext';
import {
    type ScopedWarehouseConnection,
    type WarehouseClientFactory,
} from '../WarehouseClientFactory/WarehouseClientFactory';

const gzipAsync = promisify(gzip);

export const withConnectionWarnings = (
    report: CompilationHistoryReport,
    warnings: string[],
): CompilationHistoryReport =>
    warnings.length === 0
        ? report
        : { ...report, connectionWarnings: warnings };

export type FetchSourceManifest = (
    source: CompilableDbtSource,
    warehouseCredentials: CreateWarehouseCredentials,
    connection: ScopedWarehouseConnection,
) => Promise<DbtManifestFetchResult>;

export type LoadExtraConnectionCredentials = (
    warehouseConnectionUuid: string,
) => Promise<CreateWarehouseCredentials>;

type SourceDiskLifecycle = {
    releaseSourceDisk?: (source: CompilableDbtSource) => Promise<void>;
    releaseAllSourceDisk?: () => Promise<void>;
};

export type PrimaryCompileInput = {
    releaseDisk?: () => Promise<void>;
    connection: ScopedWarehouseConnection;
    fetchManifest: () => Promise<DbtManifestFetchResult>;
    dbtProjectDir: string | undefined;
    warehouseCredentials: CreateWarehouseCredentials;
    cachedWarehouse: CachedWarehouse;
};

export type MultiConnectionSave = {
    exploreStream: AsyncIterable<Explore | ExploreError>;
    bindingOf: (exploreName: string) => string | null;
    carry: MultiConnectionCarry;
    persistArtifacts: (options?: { exploresCommitted: true }) => Promise<void>;
    naming?: ExploreNaming;
    deployedSource?: { sourceUuid: string; sourceName: string };
};

export type MultiConnectionCompilation = MultiConnectionSave & {
    originalAdapter: DbtBaseProjectAdapter;
    warnings: string[];
    skippedSources: CompileJobSkippedSource[];
    compiledSources?: CompiledSourceSet;
};

type CompiledExtraGroup = {
    plan: CompileGroupPlan & { warehouseConnectionUuid: string };
    explores: (Explore | ExploreError)[];
    manifest: Buffer;
    catalog: WarehouseCatalog | null;
    modelNames: string[];
    sourceManifests: SourceManifest[];
};

type PreparedExtraGroup = Omit<CompiledExtraGroup, 'explores'> & {
    compileExplores: () => Promise<(Explore | ExploreError)[]>;
};

type MultiConnectionCompilerArguments = {
    warehouseClientFactory: WarehouseClientFactory;
    projectModel: ProjectModel;
    projectDbtSourcesModel: ProjectDbtSourcesModel;
    warehouseConnectionCompileModel: WarehouseConnectionCompileModel;
};

const stampedError = (
    explore: Explore | ExploreError,
    dbtSourceUuid: string,
): Explore | ExploreError => {
    const stamped: (Explore | ExploreError) & { dbtSourceUuid: string } = {
        ...explore,
        dbtSourceUuid,
    };
    return stamped;
};

const modelSources = (manifest: DbtManifest): ReadonlyMap<string, string> =>
    new Map(
        getModelsFromManifest(manifest).flatMap((model) =>
            model.lightdash_source_uuid
                ? [
                      [
                          getDeferredExploreName(model),
                          model.lightdash_source_uuid,
                      ] as const,
                  ]
                : [],
        ),
    );

const crossConnectionModelNames = (
    modelNames: string[],
    sources: SourceManifest[],
    plainExploreNameOwners?: PlainExploreNameOwners,
    prefixedExploreNames?: PrefixedExploreNames,
): Map<string, string> => {
    const names = new Map(modelNames.map((name) => [name, name]));
    if (!plainExploreNameOwners) return names;
    sources.forEach(({ name, dbtSourceUuid, manifest }) => {
        getModelsFromManifest(manifest).forEach((model) => {
            const qualifiedName = `${name}__${model.name}`;
            const savedName = prefixedExploreNames
                ?.get(model.name)
                ?.find(
                    ({ sourceUuid }) => sourceUuid === dbtSourceUuid,
                )?.exploreName;
            const displayName =
                plainExploreNameOwners.get(model.name)?.sourceUuid ===
                dbtSourceUuid
                    ? boundExploreName(model.name)
                    : (savedName ??
                      getDeferredExploreName({
                          unique_id: model.unique_id,
                          lightdash_source_uuid: dbtSourceUuid,
                      }));
            names.set(qualifiedName, displayName);
        });
    });
    return names;
};

const withErrorSource = (
    explore: Explore | ExploreError,
    sources: ReadonlyMap<string, string>,
): Explore | ExploreError => {
    const dbtSourceUuid = sources.get(explore.name);
    return isExploreError(explore) && dbtSourceUuid !== undefined
        ? stampedError(explore, dbtSourceUuid)
        : explore;
};

class ExtraConnectionCheckError extends Error {
    constructor(readonly refusal: unknown) {
        super('Extra connection check failed');
    }
}

type MultiConnectionCompileInput = SourceDiskLifecycle & {
    onSourceWarning?: (warning: string) => Promise<void>;
    secretValues?: CompileSecretValues;
    loadLastSavedProjectConfig?: () => Promise<LightdashProjectConfig>;
    projectUuid: string;
    context: ConnectionContext;
    primary: PrimaryCompileInput;
    dbtVersion: SupportedDbtVersions;
    fetchSourceManifest: FetchSourceManifest;
    mixedWarehouseConnectionsEnabled: boolean;
    compileSourcesIndividually?: boolean;
    dbtSources?: BoundProjectDbtSource[];
    concurrency: number;
    loadExtraCredentials: LoadExtraConnectionCredentials;
    beforeLoadExtraCredentials?: () => Promise<void>;
    trackingParams?: TrackingParams;
    analytics?: LightdashAnalytics;
};

export class MultiConnectionCompiler {
    private readonly projectModel: ProjectModel;

    private readonly projectDbtSourcesModel: ProjectDbtSourcesModel;

    private readonly warehouseConnectionCompileModel: WarehouseConnectionCompileModel;

    private readonly warehouseClientFactory: WarehouseClientFactory;

    constructor(args: MultiConnectionCompilerArguments) {
        this.projectModel = args.projectModel;
        this.warehouseClientFactory = args.warehouseClientFactory;
        this.projectDbtSourcesModel = args.projectDbtSourcesModel;
        this.warehouseConnectionCompileModel =
            args.warehouseConnectionCompileModel;
    }

    async planGroups(
        projectUuid: string,
        dbtSources?: BoundProjectDbtSource[],
    ): Promise<CompileGroupPlan[]> {
        const [connections, sources] = await Promise.all([
            this.warehouseConnectionCompileModel.getCompileConnections(
                projectUuid,
            ),
            dbtSources ??
                this.projectDbtSourcesModel.getSourcesWithBindings(projectUuid),
        ]);
        return planCompileGroups({ connections, sources });
    }

    private static async fetchSourceManifests(
        sources: CompilableDbtSource[],
        warehouseCredentials: CreateWarehouseCredentials,
        connection: ScopedWarehouseConnection,
        fetchSourceManifest: FetchSourceManifest,
        concurrency: number,
        primaryTask?: {
            context: Omit<
                SourceManifest,
                'manifest' | 'selectedModelIds' | 'projectFiles'
            >;
            fetch: () => Promise<DbtManifestFetchResult>;
            releaseDisk?: () => Promise<void>;
            canBeSkipped?: boolean;
        },
        lifecycle: SourceDiskLifecycle & {
            isolation?: SourceFailureIsolation;
        } = {},
    ): Promise<SourceManifest[]> {
        const activeFetches = new Set<Promise<DbtManifestFetchResult>>();
        const releaseFailed = async (error: unknown): Promise<never> => {
            await Promise.allSettled([...activeFetches]);
            await Promise.allSettled(
                sources.map(async (source) =>
                    lifecycle.releaseSourceDisk?.(source),
                ),
            );
            await primaryTask?.releaseDisk?.();
            throw error;
        };
        const sourceTasks = sources.map((source) => ({
            key: source.name,
            context: {
                name: source.name,
                precedence: source.precedence,
                dbtSourceUuid: source.projectDbtSourceUuid,
            },
            fetch: async () => {
                const repoSuffix =
                    'repository' in source.dbtConnection &&
                    source.dbtConnection.repository
                        ? ` (${source.dbtConnection.repository})`
                        : '';
                try {
                    const result = await fetchSourceManifest(
                        source,
                        warehouseCredentials,
                        connection,
                    );
                    validateDbtSourceManifest(result.manifest, source.name);
                    await lifecycle.releaseSourceDisk?.(source);
                    return result;
                } catch (error) {
                    const message = `Failed to load dbt source "${source.name}"${repoSuffix}: ${getErrorMessage(error)}`;
                    throw lifecycle.isolation
                        ? lifecycle.isolation.sourceError(message, error)
                        : new DbtSourceError(message, error);
                }
            },
        }));
        const primarySources: SourceManifest[] = [];
        const fetchPrimary = async (
            task: NonNullable<typeof primaryTask>,
        ): Promise<SourceManifest> => {
            const result = await task.fetch();
            assertValidDbtManifestIdentifiers(
                result.manifest,
                task.context.name,
            );
            await task.releaseDisk?.();
            return {
                ...task.context,
                manifest: result.manifest,
                selectedModelIds: result.selectedModelIds,
                projectFiles: result.projectFiles,
            };
        };
        if (primaryTask?.canBeSkipped) {
            try {
                primarySources.push(await fetchPrimary(primaryTask));
            } catch (error) {
                if (
                    !(await lifecycle.isolation?.skip(
                        primaryTask.context.dbtSourceUuid,
                        primaryTask.context.name,
                        error,
                        'manifest',
                    ))
                )
                    throw error;
            }
        } else if (primaryTask) {
            primarySources.push(await fetchPrimary(primaryTask));
        }
        return withUniqueLightdashYamlProjectNames([
            ...primarySources,
            ...(
                await runWithConcurrency(
                    sourceTasks,
                    concurrency,
                    async (task) => {
                        const fetch = task.fetch();
                        activeFetches.add(fetch);
                        let result: DbtManifestFetchResult;
                        try {
                            result = await fetch;
                        } catch (error) {
                            if (
                                await lifecycle.isolation?.skip(
                                    task.context.dbtSourceUuid,
                                    task.key,
                                    error,
                                    'manifest',
                                )
                            )
                                return null;
                            throw error;
                        } finally {
                            activeFetches.delete(fetch);
                        }
                        return {
                            ...task.context,
                            manifest: result.manifest,
                            selectedModelIds: result.selectedModelIds,
                            projectFiles: result.projectFiles,
                        };
                    },
                ).catch(releaseFailed)
            ).filter((entry) => entry !== null),
        ]);
    }

    private async compileExtraGroup({
        projectUuid,
        context,
        plan,
        dbtVersion,
        fetchSourceManifest,
        concurrency,
        loadExtraCredentials,
        beforeAcquireClient,
        trackingParams,
        warnings,
        lifecycle,
        compileSourcesIndividually,
        projectFiles,
        plainExploreNameOwners,
        prefixedExploreNames,
        unreadSources,
    }: {
        projectUuid: string;
        context: ConnectionContext;
        projectFiles: SourceProjectFilesRegistry;
        plainExploreNameOwners?: PlainExploreNameOwners;
        prefixedExploreNames?: PrefixedExploreNames;
        unreadSources: readonly Pick<
            BoundProjectDbtSource,
            'projectDbtSourceUuid' | 'name'
        >[];
        plan: CompileGroupPlan & { warehouseConnectionUuid: string };
        dbtVersion: SupportedDbtVersions;
        fetchSourceManifest: FetchSourceManifest;
        compileSourcesIndividually: boolean;
        concurrency: number;
        loadExtraCredentials: LoadExtraConnectionCredentials;
        beforeAcquireClient?: () => Promise<void>;
        trackingParams: TrackingParams | undefined;
        warnings: string[];
        lifecycle?: Parameters<
            typeof MultiConnectionCompiler.fetchSourceManifests
        >[6];
    }): Promise<PreparedExtraGroup | null> {
        const credentials = await loadExtraCredentials(
            plan.warehouseConnectionUuid,
        );
        if (beforeAcquireClient) {
            try {
                await beforeAcquireClient();
            } catch (error) {
                throw new ExtraConnectionCheckError(error);
            }
        }
        return this.warehouseClientFactory.withWarehouseClient(
            {
                kind: 'compile',
                projectUuid,
                credentials,
                compileGroup: {
                    listedDatabases: plan.listedDatabases,
                    onSkippedDatabase: (database) => {
                        const warning = `Connection "${plan.connectionName}" skipped listed database "${database}": it does not exist.`;
                        if (!warnings.includes(warning)) warnings.push(warning);
                    },
                },
            },
            context,
            async (connection) => {
                const { warehouseClient } = connection;
                const warehouseCredentials = connection.connectionCredentials;
                await warehouseClient.test();
                const sourceManifests =
                    await MultiConnectionCompiler.fetchSourceManifests(
                        plan.sources,
                        warehouseCredentials,
                        connection,
                        fetchSourceManifest,
                        concurrency,
                        undefined,
                        lifecycle,
                    );
                if (sourceManifests.length === 0) return null;
                const { manifest, selectedModelIds } =
                    mergeCompileGroupManifests(sourceManifests);
                let catalog: WarehouseCatalog | null = null;
                const adapterArgs = {
                    joinAvailability: compileGroupAvailability(
                        plan.sources,
                        lifecycle?.isolation?.failedSourceUuids ?? [],
                        unreadSources,
                    ),
                    warehouseClient,
                    cachedWarehouse: {
                        warehouseCatalog:
                            await this.warehouseConnectionCompileModel.getCatalogCache(
                                projectUuid,
                                plan.warehouseConnectionUuid,
                            ),
                        onWarehouseCatalogChange: async (
                            changed: WarehouseCatalog,
                        ) => {
                            catalog = changed;
                        },
                    },
                    dbtVersion,
                };
                const adapter = compileSourcesIndividually
                    ? new DbtSourceSetProjectAdapter({
                          ...adapterArgs,
                          sources: sourceManifests,
                          projectFiles,
                          plainExploreNameOwners,
                          prefixedExploreNames,
                          nameSingleSource: true,
                      })
                    : new DbtManifestProjectAdapter({
                          ...adapterArgs,
                          parsedManifest: manifest,
                          selectedModelIds,
                      });
                const sources = modelSources(manifest);
                let compileExplores: PreparedExtraGroup['compileExplores'];
                if (adapter instanceof DbtSourceSetProjectAdapter) {
                    const exploreStream = await adapter.prepareExploreStream(
                        trackingParams,
                        false,
                        true,
                        true,
                    );
                    compileExplores = async () => {
                        const explores: (Explore | ExploreError)[] = [];
                        for await (const explore of exploreStream) {
                            explores.push(withErrorSource(explore, sources));
                        }
                        return explores;
                    };
                } else {
                    const explores = (
                        await adapter.compileAllExplores(
                            trackingParams,
                            false,
                            true,
                            true,
                        )
                    ).map((explore) => withErrorSource(explore, sources));
                    compileExplores = async () => explores;
                }
                return {
                    plan,
                    sourceManifests,
                    compileExplores,
                    modelNames: getModelsFromManifest(manifest).map(
                        (model) => model.name,
                    ),
                    manifest: await gzipAsync(
                        JSON.stringify(projectMergedManifest(manifest)),
                    ),
                    catalog,
                };
            },
        );
    }

    private static async *groupExplores(
        original: AsyncIterable<Explore | ExploreError>,
        originalSources: ReadonlyMap<string, string>,
        originalConnectionName: string,
        extraGroups: CompiledExtraGroup[],
        originalModelNames: string[],
        mixedWarehouseConnectionsEnabled: boolean,
        failedSources: readonly {
            sourceUuid: string;
            sourceName: string;
        }[] = [],
        originalSourceManifests: SourceManifest[] = [],
        plainExploreNameOwners?: PlainExploreNameOwners,
        prefixedExploreNames?: PrefixedExploreNames,
    ): AsyncIterable<Explore | ExploreError> {
        const groups = [
            {
                connectionName: originalConnectionName,
                modelNames: crossConnectionModelNames(
                    originalModelNames,
                    originalSourceManifests,
                    plainExploreNameOwners,
                    prefixedExploreNames,
                ),
            },
            ...extraGroups.map((group) => ({
                connectionName: group.plan.connectionName,
                modelNames: crossConnectionModelNames(
                    group.modelNames,
                    group.sourceManifests,
                    plainExploreNameOwners,
                    prefixedExploreNames,
                ),
            })),
        ];
        const withJoinWarnings = (
            explore: Explore | ExploreError,
            connectionName: string,
        ): Explore | ExploreError => {
            if (
                (!mixedWarehouseConnectionsEnabled &&
                    failedSources.length === 0) ||
                isExploreError(explore) ||
                !explore.warnings
            )
                return explore;
            return {
                ...explore,
                warnings: explore.warnings.map((warning) => {
                    if (warning.type !== InlineErrorType.MISSING_TABLE)
                        return warning;
                    const match =
                        /^Join "(.*)" to table "(.*)" was skipped because the model is not available in this project\./.exec(
                            warning.message,
                        );
                    if (!match) return warning;
                    const [, joinName, table] = match;
                    const failedSource = failedSources.find(({ sourceName }) =>
                        table.startsWith(`${sourceName}__`),
                    );
                    if (failedSource !== undefined)
                        return {
                            ...warning,
                            message: `Join "${joinName}" to table "${table}" was skipped because source "${failedSource.sourceName}" inventory is unavailable.`,
                            skippedJoin: {
                                alias: joinName,
                                modelName: table.slice(
                                    failedSource.sourceName.length + 2,
                                ),
                                sources: [
                                    {
                                        sourceUuid: failedSource.sourceUuid,
                                        sourceName: failedSource.sourceName,
                                    },
                                ],
                            },
                        };
                    if (!mixedWarehouseConnectionsEnabled) return warning;
                    const otherGroup = groups.find(
                        (group) =>
                            group.connectionName !== connectionName &&
                            group.modelNames.has(table),
                    );
                    return otherGroup
                        ? {
                              ...warning,
                              message: `Join "${joinName}" was skipped: model "${otherGroup.modelNames.get(table)}" is on connection "${otherGroup.connectionName}", and this explore runs on connection "${connectionName}". Joins across connections are not supported.`,
                          }
                        : warning;
                }),
            };
        };
        const producers = new Map<string, string>();
        const claim = (name: string, connectionName: string) => {
            const producer = producers.get(name);
            if (producer !== undefined && producer !== connectionName) {
                throw new ParameterError(
                    `Explore "${name}" is produced by both connection "${producer}" and connection "${connectionName}". Explore names must be unique across connections.`,
                );
            }
            producers.set(name, connectionName);
        };
        extraGroups.forEach((group) =>
            group.explores.forEach((explore) =>
                claim(explore.name, group.plan.connectionName),
            ),
        );
        for await (const explore of original) {
            claim(explore.name, originalConnectionName);
            yield withJoinWarnings(
                withErrorSource(explore, originalSources),
                originalConnectionName,
            );
        }
        for (const group of extraGroups) {
            yield* group.explores.map((explore) =>
                withJoinWarnings(explore, group.plan.connectionName),
            );
        }
    }

    async compile(
        input: MultiConnectionCompileInput,
    ): Promise<MultiConnectionCompilation> {
        try {
            return await this.compileGroups(input);
        } catch (error) {
            await input.releaseAllSourceDisk?.();
            throw error;
        }
    }

    private async compileGroups({
        projectUuid,
        context,
        primary,
        dbtVersion,
        fetchSourceManifest,
        mixedWarehouseConnectionsEnabled,
        concurrency,
        loadExtraCredentials,
        beforeLoadExtraCredentials,
        trackingParams,
        analytics,
        releaseSourceDisk,
        compileSourcesIndividually = false,
        dbtSources,
        onSourceWarning = async () => {},
        secretValues = new CompileSecretValues(),
        loadLastSavedProjectConfig,
    }: MultiConnectionCompileInput): Promise<MultiConnectionCompilation> {
        const listedDbtSources = compileSourcesIndividually
            ? dbtSources
            : undefined;
        const { compiledSources: plannedDbtSources, cliDeployedSources } =
            listedDbtSources
                ? splitCliDeployedSources(listedDbtSources)
                : { compiledSources: undefined, cliDeployedSources: [] };
        const [originalPlan, ...extraPlans] = await this.planGroups(
            projectUuid,
            plannedDbtSources,
        );
        const identity =
            await this.projectModel.getDbtSourceIdentity(projectUuid);
        const unlistedProjectSources = await listUnlistedProjectSources(
            listedDbtSources,
            identity,
            (sourceUuid) =>
                this.projectModel.countCachedExploresForDbtSource(
                    projectUuid,
                    sourceUuid,
                ),
        );
        const unreadSources = [
            ...unlistedProjectSources,
            ...cliDeployedSources,
        ];
        const warnings: string[] = [];
        const isolation = new SourceFailureIsolation(
            this.projectModel,
            projectUuid,
            compileSourcesIndividually ? null : identity.dbtSourceUuid,
            onSourceWarning,
            secretValues,
            loadLastSavedProjectConfig !== undefined,
        );
        const lifecycle = { isolation, releaseSourceDisk };
        const projectFiles = new SourceProjectFilesRegistry();
        const namedSources =
            listedDbtSources ??
            [originalPlan, ...extraPlans].flatMap((plan) => plan.sources);
        const plainExploreNameOwners = compileSourcesIndividually
            ? await this.projectModel.getPlainExploreNameOwners(
                  projectUuid,
                  identity.dbtSourceUuid,
                  [...namedSources, ...unlistedProjectSources],
              )
            : undefined;
        const prefixedExploreNames = compileSourcesIndividually
            ? await this.projectModel.getPrefixedExploreNames(
                  projectUuid,
                  identity.dbtSourceUuid,
                  namedSources,
              )
            : undefined;
        const originalSources =
            await MultiConnectionCompiler.fetchSourceManifests(
                originalPlan.sources,
                primary.warehouseCredentials,
                primary.connection,
                fetchSourceManifest,
                concurrency,
                plannedDbtSources
                    ? undefined
                    : {
                          releaseDisk: primary.releaseDisk,
                          context: {
                              name: identity.dbtSourceName,
                              precedence: 0,
                              dbtSourceUuid: identity.dbtSourceUuid,
                          },
                          fetch: () => primary.fetchManifest(),
                          canBeSkipped: compileSourcesIndividually,
                      },
                lifecycle,
            );
        const originalMerged =
            originalSources.length > 0
                ? mergeCompileGroupManifests(originalSources)
                : null;
        const originalAdapterArgs = {
            joinAvailability: compileGroupAvailability(
                originalPlan.sources,
                isolation.failedSourceUuids,
                unreadSources,
            ),
            warehouseClient: primary.connection.deriveClient(
                primary.warehouseCredentials,
                {
                    compileGroup: {
                        listedDatabases: originalPlan.listedDatabases,
                        onSkippedDatabase: (database) => {
                            warnings.push(
                                `Connection "${originalPlan.connectionName}" skipped listed database "${database}": it does not exist.`,
                            );
                        },
                    },
                },
            ),
            cachedWarehouse: primary.cachedWarehouse,
            dbtVersion,
            analytics,
            dbtProjectDir: primary.dbtProjectDir,
        };
        const originalAdapter = compileSourcesIndividually
            ? new DbtSourceSetProjectAdapter({
                  ...originalAdapterArgs,
                  sources: originalSources,
                  projectFiles,
                  allowNoSources: true,
                  plainExploreNameOwners,
                  prefixedExploreNames,
                  nameSingleSource: true,
              })
            : new DbtManifestProjectAdapter({
                  ...originalAdapterArgs,
                  parsedManifest: originalMerged!.manifest,
                  selectedModelIds: originalMerged!.selectedModelIds,
              });
        const originalStream = await originalAdapter.prepareExploreStream(
            trackingParams,
            false,
            true,
            true,
        );

        const compiledExtraGroups: CompiledExtraGroup[] = [];
        const failedConnectionUuids: string[] = [];
        const skippedConnections: CompileJobSkippedSource[] = [];
        const keepPreviousExplores = async (
            extraPlan: CompileGroupPlan & { warehouseConnectionUuid: string },
            error: unknown,
            loadedWarehouseType: CreateWarehouseCredentials['type'] | null,
        ) => {
            let extraWarehouseType = loadedWarehouseType;
            if (error instanceof ExtraConnectionCheckError) throw error.refusal;
            if (
                error instanceof ManifestCollisionError ||
                isFatalSourceFailure(error)
            )
                throw error;
            failedConnectionUuids.push(extraPlan.warehouseConnectionUuid);
            if (analytics) {
                if (extraWarehouseType === null) {
                    try {
                        extraWarehouseType =
                            (
                                await this.projectModel.getWarehouseConnectionsMetadata(
                                    projectUuid,
                                )
                            ).find(
                                (connection) =>
                                    connection.warehouseConnectionUuid ===
                                    extraPlan.warehouseConnectionUuid,
                            )?.warehouseType ?? null;
                    } catch (metadataError) {
                        Logger.warn(
                            'Failed to resolve the extra connection warehouse type',
                            metadataError,
                        );
                    }
                }
                try {
                    const organizationId =
                        trackingParams?.organizationUuid ??
                        (await this.projectModel.getSummary(projectUuid))
                            .organizationUuid;
                    analytics.track({
                        event: 'warehouse_connection.compile_warning',
                        ...(trackingParams?.userUuid
                            ? { userId: trackingParams.userUuid }
                            : {
                                  anonymousId: LightdashAnalytics.anonymousId,
                              }),
                        properties: {
                            organizationId,
                            projectId: projectUuid,
                            warehouseConnectionId:
                                extraPlan.warehouseConnectionUuid,
                            connectionKind: 'extra',
                            warehouseType: extraWarehouseType,
                            connectionCount: 1 + extraPlans.length,
                            credentialSource: null,
                            reason: 'extra_connection_failed',
                            outcome: 'previous_explores_kept',
                        },
                    });
                } catch {
                    Logger.warn(
                        'Failed to track extra connection compile warning',
                    );
                }
            }
            const warning = `Connection "${
                extraPlan.connectionName
            }" failed to compile, so its previous explores are kept${
                loadLastSavedProjectConfig
                    ? ' and the project config of its sources from the last successful refresh is still in use'
                    : ''
            }: ${secretValues.mask(getErrorMessage(error))}`;
            warnings.push(warning);
            skippedConnections.push({
                kind: 'connection',
                name: extraPlan.connectionName,
                message: warning,
            });
            Logger.warn(
                `dbt.compile.connectionCarriedForward projectUuid=${projectUuid} warehouseConnectionUuid=${extraPlan.warehouseConnectionUuid}: ${warning}`,
            );
        };
        const preparedExtraGroups: {
            group: PreparedExtraGroup;
            warehouseType: CreateWarehouseCredentials['type'] | null;
        }[] = [];
        await extraPlans.reduce(async (previous, plan) => {
            await previous;
            const extraPlan = plan as CompileGroupPlan & {
                warehouseConnectionUuid: string;
            };
            if (beforeLoadExtraCredentials) await beforeLoadExtraCredentials();
            let extraWarehouseType: CreateWarehouseCredentials['type'] | null =
                null;
            try {
                const preparedGroup = await this.compileExtraGroup({
                    projectUuid,
                    context,
                    plan: extraPlan,
                    dbtVersion,
                    fetchSourceManifest,
                    concurrency,
                    loadExtraCredentials: async (uuid) => {
                        const credentials = await loadExtraCredentials(uuid);
                        extraWarehouseType = credentials.type;
                        return credentials;
                    },
                    beforeAcquireClient: beforeLoadExtraCredentials,
                    trackingParams,
                    warnings,
                    lifecycle,
                    compileSourcesIndividually,
                    projectFiles,
                    plainExploreNameOwners,
                    prefixedExploreNames,
                    unreadSources,
                });
                if (preparedGroup)
                    preparedExtraGroups.push({
                        group: preparedGroup,
                        warehouseType: extraWarehouseType,
                    });
            } catch (error) {
                projectFiles.unregister(
                    extraPlan.sources.map(
                        (source) => source.projectDbtSourceUuid,
                    ),
                );
                await keepPreviousExplores(
                    extraPlan,
                    error,
                    extraWarehouseType,
                );
            }
        }, Promise.resolve());
        let lastSavedConfigKept = false;
        const keepsUnreadSourceConfig = keepsSourceWithUnreadProjectConfig(
            listedDbtSources ?? [],
        );
        const keepLastSavedConfigOfSkippedSources = async () => {
            if (
                lastSavedConfigKept ||
                !loadLastSavedProjectConfig ||
                (isolation.failedSourceUuids.length === 0 &&
                    failedConnectionUuids.length === 0 &&
                    !keepsUnreadSourceConfig)
            )
                return;
            lastSavedConfigKept = true;
            projectFiles.keepLastSavedConfig(
                await loadLastSavedProjectConfig(),
            );
        };
        await keepLastSavedConfigOfSkippedSources();
        await preparedExtraGroups.reduce(
            async (previous, { group, warehouseType }) => {
                await previous;
                const { compileExplores, ...compiledGroup } = group;
                try {
                    compiledExtraGroups.push({
                        ...compiledGroup,
                        explores: await compileExplores(),
                    });
                } catch (error) {
                    projectFiles.unregister(
                        group.plan.sources.map(
                            (source) => source.projectDbtSourceUuid,
                        ),
                    );
                    await keepPreviousExplores(
                        group.plan,
                        error,
                        warehouseType,
                    );
                    await keepLastSavedConfigOfSkippedSources();
                }
            },
            Promise.resolve(),
        );

        const extraBindings = new Map(
            compiledExtraGroups.flatMap((group) =>
                group.explores.map(
                    (explore) =>
                        [
                            explore.name,
                            group.plan.warehouseConnectionUuid,
                        ] as const,
                ),
            ),
        );
        if (originalMerged === null && compiledExtraGroups.length === 0) {
            throw isolation.failedSourceUuids.length > 0
                ? isolation.everySourceFailedError(
                      skippedConnections.map(({ message }) => message),
                  )
                : new ParameterError(
                      `No dbt source could be compiled. ${warnings.join(' ')}`,
                  );
        }
        const originalManifest =
            originalMerged !== null && originalPlan.sources.length > 0
                ? await gzipAsync(
                      JSON.stringify(
                          projectMergedManifest(originalMerged.manifest),
                      ),
                  )
                : null;

        warnings.push(...isolation.warnings);
        if (originalAdapter instanceof DbtSourceSetProjectAdapter) {
            const projectFileWarnings =
                originalAdapter.getProjectFileWarnings();
            await projectFileWarnings.reduce(async (previous, warning) => {
                await previous;
                await onSourceWarning(warning);
            }, Promise.resolve());
            warnings.push(...projectFileWarnings);
        }
        const skippedPlanSources = [originalPlan, ...extraPlans].flatMap(
            (plan) =>
                plan.sources
                    .filter(
                        (source) =>
                            isolation.failedSourceUuids.includes(
                                source.projectDbtSourceUuid,
                            ) ||
                            (plan.warehouseConnectionUuid !== null &&
                                failedConnectionUuids.includes(
                                    plan.warehouseConnectionUuid,
                                )),
                    )
                    .map((source) => ({
                        sourceUuid: source.projectDbtSourceUuid,
                        sourceName: source.name,
                    })),
        );
        const failedSources = compileSourcesIndividually
            ? skippedPlanSources
            : [];
        const carriedDbtSourceUuids = [
            ...new Set([
                ...isolation.failedSourceUuids,
                ...failedSources.map(({ sourceUuid }) => sourceUuid),
                ...unreadSources.map((source) => source.projectDbtSourceUuid),
            ]),
        ];
        const refreshedSourceUuids = [
            ...(compileSourcesIndividually ? [] : [identity.dbtSourceUuid]),
            ...originalSources.map((source) => source.dbtSourceUuid),
            ...compiledExtraGroups.flatMap((group) =>
                group.sourceManifests.map((source) => source.dbtSourceUuid),
            ),
        ];
        const compiledSources: CompiledSourceSet = {
            strategy: compileSourcesIndividually
                ? 'individual_sources'
                : 'merged_manifest',
            sources: compilationSourceStatuses({
                sources: [
                    ...(listedDbtSources
                        ? []
                        : [
                              {
                                  projectDbtSourceUuid: identity.dbtSourceUuid,
                                  name: identity.dbtSourceName,
                              },
                          ]),
                    ...namedSources,
                ].map((source) => ({
                    sourceUuid: source.projectDbtSourceUuid,
                    sourceName: source.name,
                })),
                compiledSourceUuids: refreshedSourceUuids,
                skippedSourceUuids: [
                    ...isolation.failedSourceUuids,
                    ...skippedPlanSources.map((source) => source.sourceUuid),
                ],
            }),
        };
        return {
            originalAdapter,
            exploreStream: MultiConnectionCompiler.groupExplores(
                originalStream,
                originalMerged === null
                    ? new Map()
                    : modelSources(originalMerged.manifest),
                originalPlan.connectionName,
                compiledExtraGroups,
                originalMerged === null
                    ? []
                    : getModelsFromManifest(originalMerged.manifest).map(
                          (model) => model.name,
                      ),
                mixedWarehouseConnectionsEnabled,
                failedSources,
                originalSources,
                plainExploreNameOwners,
                prefixedExploreNames,
            ),
            bindingOf: (exploreName) => extraBindings.get(exploreName) ?? null,
            carry: {
                kind: 'connections',
                warehouseConnectionUuids: failedConnectionUuids,
                ...(carriedDbtSourceUuids.length > 0
                    ? { dbtSourceUuids: carriedDbtSourceUuids }
                    : {}),
            },
            warnings,
            skippedSources: [
                ...isolation.skippedSources,
                ...skippedConnections,
            ],
            compiledSources,
            naming: {
                mode: 'refresh',
                compileSourcesIndividually,
                warnings,
                ...(failedSources.length > 0 ? { failedSources } : {}),
                refreshedSourceUuids,
                models: [
                    ...(originalMerged === null
                        ? []
                        : [
                              {
                                  manifest: originalMerged.manifest,
                                  sources: originalSources,
                              },
                          ]),
                    ...compiledExtraGroups.map((group) => ({
                        manifest: mergeCompileGroupManifests(
                            group.sourceManifests,
                        ).manifest,
                        sources: group.sourceManifests,
                    })),
                ].flatMap(({ manifest, sources }) =>
                    getExploreIdentities(
                        getModelsFromManifest(
                            compileSourcesIndividually
                                ? withSingleSourceName(manifest, sources)
                                : manifest,
                        ),
                    ),
                ),
            },
            persistArtifacts: async () => {
                if (originalManifest !== null) {
                    await this.projectModel.upsertMergedManifest(
                        projectUuid,
                        originalManifest,
                    );
                } else if (
                    originalMerged !== null ||
                    listedDbtSources?.every(
                        (source) => source.warehouseConnectionUuid !== null,
                    )
                ) {
                    await this.projectModel.deleteMergedManifest(projectUuid);
                }
                await Promise.all(
                    compiledExtraGroups.map(async (group) => {
                        await this.warehouseConnectionCompileModel.saveCompileArtifacts(
                            projectUuid,
                            group.plan.warehouseConnectionUuid,
                            {
                                manifest: group.manifest,
                                catalog: group.catalog,
                            },
                        );
                    }),
                );
            },
        };
    }

    async save(
        projectUuid: string,
        compilation: MultiConnectionSave,
        beforeWrite?: StagedExploreWriteCheck,
    ): Promise<{ cachedExploreUuids: string[] }> {
        const saved = await this.projectModel.saveMultiConnectionExplores(
            projectUuid,
            (async function* boundExplores(): AsyncIterable<BoundExplore> {
                for await (const explore of compilation.exploreStream) {
                    yield {
                        explore,
                        warehouseConnectionUuid: compilation.bindingOf(
                            explore.name,
                        ),
                    };
                }
            })(),
            compilation.carry,
            beforeWrite,
            compilation.naming,
        );
        markCompilePublished();
        await compilation.persistArtifacts({ exploresCommitted: true });
        return saved;
    }

    async preparePreviewDeploy({
        projectUuid,
        explores,
        sourcesByPackage,
        sourceAliases,
    }: {
        projectUuid: string;
        explores: (Explore | ExploreError)[];
        sourcesByPackage: ReadonlyMap<string, string>;
        sourceAliases: ReadonlyMap<string, string>;
    }): Promise<MultiConnectionSave> {
        const { destinations } = await getCliDeployDestinations(
            {
                projectModel: this.projectModel,
                projectDbtSourcesModel: this.projectDbtSourcesModel,
            },
            projectUuid,
        );
        const bindings = new Map(
            [...destinations].map(([sourceUuid, destination]) => [
                sourceUuid,
                destination.warehouseConnectionUuid,
            ]),
        );
        const sourceOf = (explore: Explore | ExploreError): string => {
            const packageName =
                explore.tables?.[explore.baseTable ?? explore.name]
                    ?.dbtPackageName;
            const sourceUuid = packageName
                ? sourcesByPackage.get(packageName)
                : undefined;
            if (!sourceUuid || !bindings.has(sourceUuid)) {
                throw new ParameterError(
                    'The preview deploy has no source for an uploaded explore.',
                );
            }
            return sourceUuid;
        };
        const sourceByName = new Map(
            explores.map((explore) => [explore.name, sourceOf(explore)]),
        );
        const sourceNames = new Map(
            [...destinations].map(([sourceUuid, destination]) => [
                sourceUuid,
                destination.dbtSourceName,
            ]),
        );
        const warnings: string[] = [];
        return {
            naming: {
                mode: 'deploy',
                sourceMapping: { sourcesByPackage, sourceAliases },
                models: [],
                refreshedSourceUuids: [...new Set(sourceByName.values())],
                warnings,
                onPublished: (published) =>
                    explores.splice(0, explores.length, ...published),
            },
            exploreStream: (async function* deployedExplores() {
                for (const explore of explores) {
                    const dbtSourceUuid = sourceOf(explore);
                    const stamped = explore.dbtModelIdentity
                        ? {
                              ...explore,
                              dbtModelIdentity: {
                                  ...explore.dbtModelIdentity,
                                  sourceUuid: dbtSourceUuid,
                                  sourceName:
                                      sourceNames.get(dbtSourceUuid) ?? null,
                              },
                          }
                        : explore;
                    yield stamped.tables
                        ? {
                              ...stamped,
                              tables: Object.fromEntries(
                                  Object.entries(stamped.tables).map(
                                      ([name, table]) => [
                                          name,
                                          {
                                              ...table,
                                              dbtSourceName: sourceNames.get(
                                                  (table.dbtPackageName
                                                      ? sourcesByPackage.get(
                                                            table.dbtPackageName,
                                                        )
                                                      : undefined) ??
                                                      dbtSourceUuid,
                                              ),
                                              dbtSourceUuid:
                                                  (table.dbtPackageName
                                                      ? sourcesByPackage.get(
                                                            table.dbtPackageName,
                                                        )
                                                      : undefined) ??
                                                  dbtSourceUuid,
                                          },
                                      ],
                                  ),
                              ),
                          }
                        : stampedError(explore, dbtSourceUuid);
                }
            })(),
            bindingOf: (name) => bindings.get(sourceByName.get(name)!) ?? null,
            carry: {
                kind: 'otherDbtSourceSet',
                dbtSourceUuids: [...new Set(sourceByName.values())],
                packageSources: Object.fromEntries(sourcesByPackage),
                sourceAliases: Object.fromEntries(sourceAliases),
            },
            persistArtifacts: async () => {},
        };
    }

    async prepareSourceDeploy({
        projectUuid,
        projectDbtSourceUuid,
        explores,
    }: {
        projectUuid: string;
        projectDbtSourceUuid: string | null;
        explores: (Explore | ExploreError)[];
    }): Promise<MultiConnectionSave> {
        const {
            projectDbtSourceUuid: dbtSourceUuid,
            dbtSourceName,
            warehouseConnectionUuid,
        } = await resolveCliDeployDestination(
            {
                projectModel: this.projectModel,
                projectDbtSourcesModel: this.projectDbtSourcesModel,
            },
            projectUuid,
            projectDbtSourceUuid,
        );
        const warnings: string[] = [];
        const deployed = explores.map((explore) =>
            stampCliDeployExplore(explore, { dbtSourceUuid, dbtSourceName }),
        );
        return {
            deployedSource: {
                sourceUuid: dbtSourceUuid,
                sourceName: dbtSourceName,
            },
            naming: {
                mode: 'deploy',
                models: [],
                refreshedSourceUuids: [dbtSourceUuid],
                warnings,
                onPublished: (published) =>
                    explores.splice(0, explores.length, ...published),
            },
            exploreStream: (async function* deployedExplores() {
                yield* deployed;
            })(),
            bindingOf: () => warehouseConnectionUuid,
            carry: {
                kind: 'otherDbtSources',
                dbtSourceUuid,
                warehouseConnectionUuid,
            },
            persistArtifacts: async () => {},
        };
    }
}
