import {
    assertValidDbtManifestIdentifiers,
    getDbtManifestVersion,
    getModelInventoryFromManifest,
    isExploreError,
    isLightdashYamlModelNode,
    isSupportedDbtAdapter,
    iterateExplores,
    NotFoundError,
    ParseError,
    UnexpectedServerError,
    type DbtJoinAvailability,
    type DbtModelNode,
    type DbtRawModelNode,
    type DbtRpcGetManifestResults,
    type Explore,
    type ExploreError,
    type LightdashProjectConfig,
    type PlainExploreNameOwners,
    type PrefixedExploreNames,
    type ProjectContextEntry,
    type SupportedDbtVersions,
} from '@lightdash/common';
import { type WarehouseClient } from '@lightdash/warehouses';
import { type LightdashAnalytics } from '../analytics/LightdashAnalytics';
import Logger from '../logging/logger';
import {
    type CachedWarehouse,
    type DbtClient,
    type TrackingParams,
} from '../types';
import {
    prepareIndividualSourceManifests,
    type SourceManifest,
} from './CompileGroup';
import {
    DbtBaseProjectAdapter,
    explorePostProcessors,
    type ValidatedManifestModels,
} from './dbtBaseProjectAdapter';
import { SourceProjectFilesRegistry } from './sourceProjectFiles';

class SourceSetDbtClient implements DbtClient {
    async test(): Promise<void> {}

    async getDbtManifest(): Promise<DbtRpcGetManifestResults> {
        throw new UnexpectedServerError(
            'A set of dbt sources compiled individually has no single manifest',
        );
    }

    getSelector(): string | undefined {
        return undefined;
    }
}

const withErrorSource = (
    explore: Explore | ExploreError,
    dbtSourceUuid: string,
): Explore | ExploreError => {
    if (!isExploreError(explore)) return explore;
    const stamped: ExploreError & { dbtSourceUuid: string } = {
        ...explore,
        dbtSourceUuid,
    };
    return stamped;
};

type PreparedSource = ValidatedManifestModels & {
    source: SourceManifest;
    models: DbtRawModelNode[];
    yamlModels: DbtModelNode[];
};

type DbtSourceSetProjectAdapterArgs = {
    sources: SourceManifest[];
    joinAvailability?: DbtJoinAvailability;
    plainExploreNameOwners?: PlainExploreNameOwners;
    prefixedExploreNames?: PrefixedExploreNames;
    warehouseClient: WarehouseClient;
    cachedWarehouse: CachedWarehouse;
    dbtVersion: SupportedDbtVersions;
    analytics?: LightdashAnalytics;
    dbtProjectDir?: string;
    projectFiles?: SourceProjectFilesRegistry;
    lastSavedProjectConfig?: LightdashProjectConfig;
    allowNoSources?: boolean;
    nameSingleSource?: boolean;
};

export class DbtSourceSetProjectAdapter extends DbtBaseProjectAdapter {
    private readonly sources: SourceManifest[];

    private readonly projectFiles: SourceProjectFilesRegistry;

    private readonly plainExploreNameOwners: PlainExploreNameOwners;

    private readonly prefixedExploreNames: PrefixedExploreNames;

    constructor({
        sources,
        joinAvailability,
        plainExploreNameOwners = new Map(),
        prefixedExploreNames = new Map(),
        warehouseClient,
        cachedWarehouse,
        dbtVersion,
        analytics,
        dbtProjectDir,
        projectFiles,
        lastSavedProjectConfig,
        allowNoSources = false,
        nameSingleSource = false,
    }: DbtSourceSetProjectAdapterArgs) {
        super(
            new SourceSetDbtClient(),
            warehouseClient,
            cachedWarehouse,
            dbtVersion,
            dbtProjectDir,
            analytics,
            joinAvailability,
        );
        if (sources.length === 0 && !allowNoSources) {
            throw new UnexpectedServerError(
                'A set of dbt sources needs at least one source',
            );
        }
        this.sources = prepareIndividualSourceManifests(sources, {
            nameSingleSource,
        });
        this.projectFiles = projectFiles ?? new SourceProjectFilesRegistry();
        this.projectFiles.register(this.sources);
        if (lastSavedProjectConfig)
            this.projectFiles.keepLastSavedConfig(lastSavedProjectConfig);
        this.plainExploreNameOwners = plainExploreNameOwners;
        this.prefixedExploreNames = prefixedExploreNames;
    }

    public async getLightdashProjectConfig(
        trackingParams?: TrackingParams,
    ): Promise<LightdashProjectConfig> {
        return this.projectFiles.hasProjectFiles()
            ? this.projectFiles.lightdashProjectConfig().config
            : super.getLightdashProjectConfig(trackingParams);
    }

    public async getLightdashProjectConfigForSave(
        trackingParams: TrackingParams,
    ): Promise<LightdashProjectConfig> {
        const config = await this.getLightdashProjectConfig(trackingParams);
        if (!this.projectFiles.hasCompleteProjectConfig()) return config;
        return {
            ...config,
            parameters: config.parameters ?? {},
            defaults: config.defaults ?? {},
        };
    }

    public async getProjectContext(
        publishedExplores?: readonly (Explore | ExploreError)[],
    ): Promise<ProjectContextEntry[]> {
        return this.projectFiles.hasProjectFiles()
            ? this.projectFiles.projectContext(publishedExplores).entries
            : super.getProjectContext();
    }

    public getProjectFileWarnings(): string[] {
        return this.projectFiles.hasProjectFiles()
            ? [
                  ...this.projectFiles.lightdashProjectConfig().warnings,
                  ...this.projectFiles.projectContext().warnings,
              ]
            : [];
    }

    public async prepareExploreStream(
        trackingParams?: TrackingParams,
        loadSources: boolean = false,
        allowPartialCompilation: boolean = true,
        deferExploreNaming: boolean = false,
    ): Promise<AsyncIterable<Explore | ExploreError>> {
        if (this.sources.length === 0) {
            return (async function* noExplores() {
                yield* [];
            })();
        }
        const [primary] = this.sources;
        if (!isSupportedDbtAdapter(primary.manifest.metadata)) {
            throw new ParseError(
                `Dbt project not supported. dbt adapter ${primary.manifest.metadata.adapter_type} is not supported`,
                {},
            );
        }
        const adapterType = primary.manifest.metadata.adapter_type;

        const prepared: PreparedSource[] = this.sources.map((source) => {
            assertValidDbtManifestIdentifiers(source.manifest, source.name);
            const models = DbtBaseProjectAdapter.selectManifestModels(
                source.manifest,
                source.selectedModelIds,
            );
            const yamlModels = models.filter((model) =>
                isLightdashYamlModelNode(model),
            ) as DbtModelNode[];
            const dbtModels = models.filter(
                (model) => !isLightdashYamlModelNode(model),
            );
            if (dbtModels.length === 0) {
                return {
                    source,
                    models,
                    yamlModels,
                    validModels: [],
                    failedExplores: [],
                    unavailableModels: [],
                };
            }
            return {
                source,
                models,
                yamlModels,
                ...DbtBaseProjectAdapter.validateManifestModels(
                    source.manifest,
                    dbtModels,
                    adapterType,
                    getDbtManifestVersion(source.manifest),
                    deferExploreNaming,
                    allowPartialCompilation,
                ),
            };
        });
        Logger.info(
            `dbt.compile.individualSources sources=${prepared.length} models=${prepared
                .map(({ source, models }) => `${source.name}:${models.length}`)
                .join(',')} lightdashYamlModels=${prepared.reduce(
                (count, { yamlModels }) => count + yamlModels.length,
                0,
            )}`,
        );
        if (prepared.every(({ models }) => models.length === 0)) {
            throw new NotFoundError(`No models found`);
        }

        const dbtModels = prepared.flatMap(({ validModels }) => validModels);
        const typedModels =
            dbtModels.length > 0
                ? await this.attachTypes(dbtModels, adapterType, trackingParams)
                : [];
        const typedModelsBySource = new Map<string, DbtModelNode[]>();
        [
            ...typedModels,
            ...prepared.flatMap(({ yamlModels }) => yamlModels),
        ].forEach((model) => {
            const sourceUuid = model.lightdash_source_uuid;
            if (sourceUuid === undefined) {
                throw new UnexpectedServerError(
                    `dbt model "${model.unique_id}" has no source`,
                );
            }
            const sourceModels = typedModelsBySource.get(sourceUuid);
            if (sourceModels) sourceModels.push(model);
            else typedModelsBySource.set(sourceUuid, [model]);
        });

        const disableTimestampConversion =
            this.warehouseClient.credentials.type === 'snowflake' &&
            this.warehouseClient.credentials.disableTimestampConversion ===
                true;
        const modelInventory = this.sources.flatMap((source) =>
            getModelInventoryFromManifest(source.manifest),
        );
        const unavailableModels = Object.freeze(
            prepared.flatMap((entry) => entry.unavailableModels),
        );
        const {
            warehouseClient,
            joinAvailability,
            plainExploreNameOwners,
            prefixedExploreNames,
        } = this;

        const readableSourceUuids = new Set(
            prepared.map(({ source }) => source.dbtSourceUuid),
        );
        const readProjectConfig = () =>
            this.getLightdashProjectConfig(trackingParams);
        const sourceExplores = (
            lightdashProjectConfig: LightdashProjectConfig,
        ) =>
            prepared.map(({ source }) => {
                const ownModels = typedModelsBySource.get(source.dbtSourceUuid);
                if (ownModels === undefined) return null;
                const explores = iterateExplores(
                    ownModels,
                    loadSources,
                    adapterType,
                    warehouseClient,
                    lightdashProjectConfig,
                    {
                        disableTimestampConversion,
                        allowPartialCompilation,
                        postProcessors: explorePostProcessors,
                        deferExploreNaming,
                        modelInventory,
                        joinAvailability,
                        plainExploreNameOwners,
                        readableSourceUuids,
                        prefixedExploreNames,
                        unavailableModels,
                        allowCrossSourceJoinFallback:
                            source.manifest
                                .lightdash_model_inventory_complete !== false,
                        joinOnlyModels: [
                            ...typedModelsBySource.entries(),
                        ].flatMap(([sourceUuid, models]) =>
                            sourceUuid === source.dbtSourceUuid ? [] : models,
                        ),
                    },
                );
                return (async function* exploresWithSource() {
                    for await (const explore of explores)
                        yield withErrorSource(explore, source.dbtSourceUuid);
                })();
            });
        const failedExplores = prepared.flatMap((entry) =>
            DbtBaseProjectAdapter.nameFailedExplores(
                entry.failedExplores,
                entry.models,
                deferExploreNaming,
            ).map((explore) =>
                withErrorSource(explore, entry.source.dbtSourceUuid),
            ),
        );
        return (async function* mergedSourceExplores() {
            for (const explores of sourceExplores(await readProjectConfig())) {
                if (explores !== null) yield* explores;
            }
            yield* failedExplores;
            Logger.info('Finished compiling explores');
        })();
    }
}
