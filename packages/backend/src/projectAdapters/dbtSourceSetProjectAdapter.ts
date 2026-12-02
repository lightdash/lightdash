import {
    assertValidDbtManifestIdentifiers,
    getDbtManifestVersion,
    getModelInventoryFromManifest,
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
    type ProjectContextEntry,
    type SupportedDbtVersions,
} from '@lightdash/common';
import { type WarehouseClient } from '@lightdash/warehouses';
import { type LightdashAnalytics } from '../analytics/LightdashAnalytics';
import Logger from '../logging/logger';
import {
    type CachedWarehouse,
    type DbtClient,
    type ProjectAdapter,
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

type PreparedSource = ValidatedManifestModels & {
    source: SourceManifest;
    models: DbtRawModelNode[];
    yamlModels: DbtModelNode[];
};

export type ProjectFilesReader = Pick<
    ProjectAdapter,
    'getLightdashProjectConfig' | 'getProjectContext'
>;

type DbtSourceSetProjectAdapterArgs = {
    sources: SourceManifest[];
    joinAvailability?: DbtJoinAvailability;
    warehouseClient: WarehouseClient;
    cachedWarehouse: CachedWarehouse;
    dbtVersion: SupportedDbtVersions;
    analytics?: LightdashAnalytics;
    dbtProjectDir?: string;
    projectFiles?: ProjectFilesReader;
};

export class DbtSourceSetProjectAdapter extends DbtBaseProjectAdapter {
    private readonly sources: SourceManifest[];

    private readonly projectFiles: ProjectFilesReader | undefined;

    constructor({
        sources,
        joinAvailability,
        warehouseClient,
        cachedWarehouse,
        dbtVersion,
        analytics,
        dbtProjectDir,
        projectFiles,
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
        if (sources.length === 0) {
            throw new UnexpectedServerError(
                'A set of dbt sources needs at least one source',
            );
        }
        this.sources = prepareIndividualSourceManifests(sources);
        this.projectFiles = projectFiles;
    }

    public async getLightdashProjectConfig(
        trackingParams?: TrackingParams,
    ): Promise<LightdashProjectConfig> {
        return this.projectFiles
            ? this.projectFiles.getLightdashProjectConfig(trackingParams)
            : super.getLightdashProjectConfig(trackingParams);
    }

    public async getProjectContext(): Promise<ProjectContextEntry[]> {
        return this.projectFiles
            ? this.projectFiles.getProjectContext()
            : super.getProjectContext();
    }

    public async prepareExploreStream(
        trackingParams?: TrackingParams,
        loadSources: boolean = false,
        allowPartialCompilation: boolean = true,
        deferExploreNaming: boolean = false,
    ): Promise<AsyncIterable<Explore | ExploreError>> {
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

        const lightdashProjectConfig =
            await this.getLightdashProjectConfig(trackingParams);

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
            typedModelsBySource.set(sourceUuid, [
                ...(typedModelsBySource.get(sourceUuid) ?? []),
                model,
            ]);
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
        const { warehouseClient, joinAvailability } = this;

        const sourceExplores = prepared.map(({ source }) => {
            const ownModels = typedModelsBySource.get(source.dbtSourceUuid);
            if (ownModels === undefined) return null;
            return iterateExplores(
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
                    unavailableModels,
                    allowCrossSourceJoinFallback:
                        source.manifest.lightdash_model_inventory_complete !==
                        false,
                    joinOnlyModels: [...typedModelsBySource.entries()].flatMap(
                        ([sourceUuid, models]) =>
                            sourceUuid === source.dbtSourceUuid ? [] : models,
                    ),
                },
            );
        });
        const failedExplores = prepared.flatMap((entry) =>
            DbtBaseProjectAdapter.nameFailedExplores(
                entry.failedExplores,
                entry.models,
                deferExploreNaming,
            ),
        );
        return (async function* mergedSourceExplores() {
            for (const explores of sourceExplores) {
                if (explores !== null) yield* explores;
            }
            yield* failedExplores;
            Logger.info('Finished compiling explores');
        })();
    }
}
