import {
    AnyType,
    applyMetricFlowMetricsToModels,
    assertValidDbtManifestIdentifiers,
    attachTypesToModels,
    catalogHasTimestampDomains,
    DbtManifestVersion,
    DbtModelNode,
    DbtPackages,
    DbtRawModelNode,
    DEFAULT_SPOTLIGHT_CONFIG,
    ensureCatalogTimestampDomainsKey,
    Explore,
    ExploreError,
    friendlyName,
    getCompiledModels,
    getDbtManifestVersion,
    getDbtModelTextError,
    getDeferredExploreName,
    getErrorMessage,
    getMissingCatalogEntries,
    getModelInventoryFromManifest,
    getModelsFromManifest,
    getSchemaStructureFromDbtModels,
    hasModelAdditionalDimension,
    haveMissingCatalogEntriesChanged,
    InlineError,
    InlineErrorType,
    isSupportedDbtAdapter,
    iterateExplores,
    loadLightdashProjectConfig,
    loadProjectContextFile,
    MissingCatalogEntryError,
    normaliseModelDatabase,
    NotFoundError,
    ParseError,
    setCatalogMissingEntries,
    SupportedDbtAdapter,
    SupportedDbtVersions,
    type AttachTypesDiagnostics,
    type DbtJoinAvailability,
    type DbtManifest,
    type LightdashProjectConfig,
    type ModelInventoryEntry,
    type ProjectContextEntry,
    type WarehouseCatalogMissingEntry,
} from '@lightdash/common';
import { ManifestValidator } from '@lightdash/common/dbt/validation';
import { WarehouseClient } from '@lightdash/warehouses';
import * as Sentry from '@sentry/node';
import fs from 'fs/promises';
import path from 'path';
import { LightdashAnalytics } from '../analytics/LightdashAnalytics';
import { preAggregatePostProcessor } from '../ee/preAggregates/postProcessor';
import Logger from '../logging/logger';
import { agentExecutionContext } from '../services/AiAccessService/agentExecutionContext';
import { traceSpan } from '../tracing/tracing';
import {
    CachedWarehouse,
    DbtClient,
    DbtManifestFetchOptions,
    DbtManifestFetchResult,
    DbtSourcePreparation,
    ProjectAdapter,
    type TrackingParams,
} from '../types';
import { markSourcePreparationFailure } from './sourcePreparationFailure';

export const explorePostProcessors = [preAggregatePostProcessor];

export type ValidatedManifestModels = {
    validModels: DbtModelNode[];
    failedExplores: ExploreError[];
    unavailableModels: readonly ModelInventoryEntry[];
};

export class DbtBaseProjectAdapter implements ProjectAdapter {
    dbtClient: DbtClient;

    warehouseClient: WarehouseClient;

    cachedWarehouse: CachedWarehouse;

    dbtVersion: SupportedDbtVersions;

    private readonly analytics: LightdashAnalytics | undefined;

    dbtProjectDir?: string;

    private preparation: Promise<DbtSourcePreparation> | null = null;

    private readonly manifestFetches = new Set<
        Promise<DbtManifestFetchResult>
    >();

    private preparationTimingsReported = false;

    /** The manifest the last explore stream was compiled from. */
    lastManifest: DbtManifest | null = null;

    /** The models the last explore stream compiled, after the selector. */
    lastCompiledModels: DbtRawModelNode[] | null = null;

    constructor(
        dbtClient: DbtClient,
        warehouseClient: WarehouseClient,
        cachedWarehouse: CachedWarehouse,
        dbtVersion: SupportedDbtVersions,
        dbtProjectDir?: string,
        analytics?: LightdashAnalytics,
        protected readonly joinAvailability?: DbtJoinAvailability,
    ) {
        this.dbtClient = dbtClient;
        this.warehouseClient = warehouseClient;
        this.cachedWarehouse = cachedWarehouse;
        this.dbtVersion = dbtVersion;
        this.dbtProjectDir = dbtProjectDir;
        this.analytics = analytics;
    }

    async destroy(): Promise<void> {
        Logger.debug(`Destroy base project adapter`);
        await this.releaseDisk();
    }

    async releaseDisk(_options?: { keepProject?: boolean }): Promise<void> {
        await Promise.allSettled([
            ...this.manifestFetches,
            ...(this.preparation ? [this.preparation] : []),
        ]);
        await this.dbtClient.cleanup?.();
        this.preparation = null;
        this.preparationTimingsReported = false;
    }

    public async test(options?: { signal?: AbortSignal }): Promise<void> {
        Logger.debug('Test dbt client');
        if (options?.signal) {
            await this.dbtClient.test(async () => {
                await this.prepareDbtSource(options);
            }, options.signal);
        } else {
            await this.dbtClient.test(async () => {
                await this.prepareDbtSource();
            });
        }
        Logger.debug('Test warehouse client');
        await this.warehouseClient.test();
    }

    public async getDbtPackages(): Promise<DbtPackages | undefined> {
        Logger.debug(`Get dbt packages`);
        if (this.dbtClient.getDbtPackages) {
            return this.dbtClient.getDbtPackages();
        }
        return undefined;
    }

    public async prepareDbtSource(options?: {
        signal?: AbortSignal;
    }): Promise<DbtSourcePreparation> {
        options?.signal?.throwIfAborted();
        this.preparation ??= (async () => {
            let depsMs: number | null = null;
            if (this.dbtClient.installDeps !== undefined) {
                const startedAt = Date.now();
                if (options?.signal)
                    await this.dbtClient.installDeps(options.signal);
                else await this.dbtClient.installDeps();
                depsMs = Date.now() - startedAt;
            }
            return {
                projectDir: this.dbtClient.installDeps
                    ? (this.dbtProjectDir ?? null)
                    : null,
                timings: { gitRefreshMs: null, depsMs },
            };
        })();
        try {
            return await this.preparation;
        } catch (error) {
            if (options?.signal?.aborted) this.preparation = null;
            throw error;
        }
    }

    public async getDbtManifest(
        options?: DbtManifestFetchOptions,
    ): Promise<DbtManifestFetchResult> {
        const fetch = this.fetchDbtManifest(options);
        this.manifestFetches.add(fetch);
        try {
            return await fetch;
        } finally {
            this.manifestFetches.delete(fetch);
        }
    }

    private async fetchDbtManifest(
        options?: DbtManifestFetchOptions,
    ): Promise<DbtManifestFetchResult> {
        const preparation = await this.prepareDbtSource(
            options?.signal ? { signal: options.signal } : undefined,
        ).catch((error: unknown) => {
            markSourcePreparationFailure(error);
            throw error;
        });
        const timings = this.preparationTimingsReported
            ? { gitRefreshMs: null, depsMs: null }
            : preparation.timings;
        this.preparationTimingsReported = true;
        Logger.debug(`Get dbt manifest`);
        const manifestStartedAt = Date.now();
        const result = await this.dbtClient.getDbtManifest(options);
        return {
            ...result,
            timings: {
                ...timings,
                manifestMs: Date.now() - manifestStartedAt,
            },
        };
    }

    public async getLightdashProjectConfig(
        trackingParams?: TrackingParams,
        configForTracking?: (
            config: LightdashProjectConfig,
        ) => LightdashProjectConfig,
    ): Promise<LightdashProjectConfig> {
        if (!this.dbtProjectDir) {
            return {
                spotlight: DEFAULT_SPOTLIGHT_CONFIG,
            };
        }

        const configPath = path.join(
            this.dbtProjectDir,
            'lightdash.config.yml',
        );

        try {
            const fileContents = await fs.readFile(configPath, 'utf8');
            const trackLoadedConfig = async (
                lightdashConfig: LightdashProjectConfig,
            ) => {
                if (trackingParams) {
                    void this.analytics?.track({
                        event: 'lightdashconfig.loaded',
                        userId: trackingParams.userUuid,
                        properties: {
                            projectId: trackingParams.projectUuid,
                            userId: trackingParams.userUuid,
                            organizationId: trackingParams.organizationUuid,
                            categories_count: Number(
                                Object.keys(
                                    lightdashConfig.spotlight.categories ?? {},
                                ).length,
                            ),
                            default_visibility:
                                lightdashConfig.spotlight.default_visibility,
                        },
                    });
                }
            };
            const config = await loadLightdashProjectConfig(
                fileContents,
                configForTracking
                    ? (loadedConfig) =>
                          trackLoadedConfig(configForTracking(loadedConfig))
                    : trackLoadedConfig,
            );
            return config;
        } catch (e) {
            Logger.debug(`No lightdash.config.yml found in ${configPath}`);

            if (e instanceof Error && 'code' in e && e.code === 'ENOENT') {
                // Return default config if file doesn't exist
                return {
                    spotlight: DEFAULT_SPOTLIGHT_CONFIG,
                };
            }
            throw e;
        }
    }

    public async getProjectContext(): Promise<ProjectContextEntry[]> {
        if (!this.dbtProjectDir) {
            return [];
        }

        const configPath = path.join(
            this.dbtProjectDir,
            'lightdash.project_context.yml',
        );

        try {
            const fileContents = await fs.readFile(configPath, 'utf8');
            return loadProjectContextFile(fileContents);
        } catch (e) {
            Logger.debug(
                `No lightdash.project_context.yml found in ${configPath}`,
            );

            if (e instanceof Error && 'code' in e && e.code === 'ENOENT') {
                return [];
            }
            throw e;
        }
    }

    public async compileAllExplores(
        trackingParams?: TrackingParams,
        loadSources: boolean = false,
        allowPartialCompilation: boolean = true,
        deferExploreNaming: boolean = false,
    ): Promise<(Explore | ExploreError)[]> {
        const stream = await this.prepareExploreStream(
            trackingParams,
            loadSources,
            allowPartialCompilation,
            deferExploreNaming,
        );
        const explores: (Explore | ExploreError)[] = [];
        for await (const explore of stream) explores.push(explore);
        return explores;
    }

    public async prepareExploreStream(
        trackingParams?: TrackingParams,
        loadSources: boolean = false,
        allowPartialCompilation: boolean = true,
        deferExploreNaming: boolean = false,
    ): Promise<AsyncIterable<Explore | ExploreError>> {
        await this.prepareDbtSource();
        Logger.debug('Get dbt manifest');
        const { manifest, selectedModelIds } =
            await this.dbtClient.getDbtManifest();
        assertValidDbtManifestIdentifiers(manifest);
        this.lastManifest = manifest;
        // Type of the target warehouse
        if (!isSupportedDbtAdapter(manifest.metadata)) {
            throw new ParseError(
                `Dbt project not supported. dbt adapter ${manifest.metadata.adapter_type} is not supported`,
                {},
            );
        }

        if (selectedModelIds) {
            Logger.info(
                `Manifest generated with selector, matched ${selectedModelIds.length} model(s)`,
            );
        }

        const models = DbtBaseProjectAdapter.selectManifestModels(
            manifest,
            selectedModelIds,
        );

        this.lastCompiledModels = models;
        const adapterType = manifest.metadata.adapter_type;

        const manifestVersion = getDbtManifestVersion(manifest);
        Logger.info(
            `Validate ${models.length} models in manifest with version ${manifestVersion}`,
        );

        if (models.length === 0) {
            throw new NotFoundError(`No models found`);
        }

        const { validModels, failedExplores, unavailableModels } =
            DbtBaseProjectAdapter.validateManifestModels(
                manifest,
                models,
                adapterType,
                manifestVersion,
                deferExploreNaming,
                allowPartialCompilation,
            );

        const lightdashProjectConfig =
            await this.getLightdashProjectConfig(trackingParams);

        const typedModels = await this.attachTypes(
            validModels,
            adapterType,
            trackingParams,
        );
        Logger.info('Convert explores');
        const disableTimestampConversion =
            this.warehouseClient.credentials.type === 'snowflake' &&
            this.warehouseClient.credentials.disableTimestampConversion ===
                true;

        const explores = iterateExplores(
            typedModels,
            loadSources,
            adapterType,
            this.warehouseClient,
            lightdashProjectConfig,
            {
                disableTimestampConversion,
                allowPartialCompilation,
                postProcessors: explorePostProcessors,
                deferExploreNaming,
                modelInventory: getModelInventoryFromManifest(manifest),
                joinAvailability: this.joinAvailability,
                unavailableModels,
                allowCrossSourceJoinFallback:
                    manifest.lightdash_model_inventory_complete !== false,
            },
        );
        const namedFailedExplores = DbtBaseProjectAdapter.nameFailedExplores(
            failedExplores,
            models,
            deferExploreNaming,
        );
        return (async function* compiledExplores() {
            yield* explores;
            yield* namedFailedExplores;
            Logger.info('Finished compiling explores');
        })();
    }

    protected static selectManifestModels(
        manifest: DbtManifest,
        selectedModelIds: string[] | undefined,
    ): DbtRawModelNode[] {
        return traceSpan({ op: 'dbt', name: 'filterManifestModels' }, () => {
            const startTime = Date.now();
            const manifestModels = getModelsFromManifest(manifest);
            Logger.info(`Manifest models ${manifestModels.length}`);
            const compiledModels = getCompiledModels(
                manifestModels,
                selectedModelIds,
            );
            Logger.info(`Compiled models ${compiledModels.length}`);
            const filtered = compiledModels.filter(
                (node: AnyType) =>
                    ['model', 'seed'].includes(node.resource_type) && node.meta,
            ) as DbtRawModelNode[];
            const elapsed = Date.now() - startTime;
            Logger.info(
                `Filtered to ${filtered.length} model(s) in ${elapsed}ms`,
            );
            return filtered;
        });
    }

    protected static validateManifestModels(
        manifest: DbtManifest,
        models: DbtRawModelNode[],
        adapterType: SupportedDbtAdapter,
        manifestVersion: DbtManifestVersion,
        deferExploreNaming: boolean,
        allowPartialCompilation: boolean,
    ): ValidatedManifestModels {
        const [validatedModels, failedExplores] =
            DbtBaseProjectAdapter._validateDbtModel(
                adapterType,
                models,
                manifestVersion,
                deferExploreNaming,
                allowPartialCompilation,
            );

        // Translate MetricFlow definitions (semantic_models + metrics) into
        // Lightdash metrics on each model, mirroring the CLI compile.
        // Best-effort: translation failures never abort the compile.
        const metricFlowTranslation = applyMetricFlowMetricsToModels(
            validatedModels,
            manifest,
            deferExploreNaming
                ? new Map(
                      validatedModels.map((model) => [
                          model.unique_id,
                          getDeferredExploreName(model),
                      ]),
                  )
                : undefined,
        );
        if (metricFlowTranslation.error !== null) {
            Logger.warn(
                `Failed to translate MetricFlow metrics, continuing without them: ${metricFlowTranslation.error}`,
            );
        }
        metricFlowTranslation.warnings.forEach((warning) =>
            Logger.debug(warning),
        );
        if (
            metricFlowTranslation.translatedCount > 0 ||
            metricFlowTranslation.skippedCount > 0
        ) {
            Logger.info(
                `Translated ${metricFlowTranslation.translatedCount} MetricFlow metric(s) into Lightdash metrics (skipped ${metricFlowTranslation.skippedCount} unsupported)`,
            );
        }

        const validatedIds = new Set(
            validatedModels.map((model) => model.unique_id),
        );
        const unavailableModels = Object.freeze(
            models
                .filter((model) => !validatedIds.has(model.unique_id))
                .map(
                    ({
                        name,
                        package_name,
                        lightdash_source_name,
                        version,
                        latest_version,
                    }) =>
                        Object.freeze({
                            name,
                            package_name,
                            lightdash_source_name,
                            version,
                            latest_version,
                        }),
                ),
        );
        return {
            validModels: metricFlowTranslation.models,
            failedExplores,
            unavailableModels,
        };
    }

    protected static nameFailedExplores(
        failedExplores: ExploreError[],
        models: DbtRawModelNode[],
        deferExploreNaming: boolean,
    ): ExploreError[] {
        const modelsByUniqueId = new Map(
            models.map((model) => [model.unique_id, model]),
        );
        return failedExplores.map((explore) => {
            const model = explore.dbtModelIdentity
                ? modelsByUniqueId.get(explore.dbtModelIdentity.uniqueId)
                : undefined;
            return deferExploreNaming && model
                ? { ...explore, name: getDeferredExploreName(model) }
                : explore;
        });
    }

    protected async attachTypes(
        models: DbtModelNode[],
        adapterType: SupportedDbtAdapter,
        trackingParams: TrackingParams | undefined,
    ): Promise<DbtModelNode[]> {
        const caseSensitiveMatching = adapterType !== 'snowflake';
        const cachedCatalog = this.cachedWarehouse?.warehouseCatalog;
        if (cachedCatalog === undefined) {
            return this.attachTypesAfterCatalogFetch(
                models,
                caseSensitiveMatching,
                'no_cache',
                trackingParams,
            );
        }
        // A cache written before timestamp domains existed would otherwise
        // be reused forever (only missing entries trigger a refetch),
        // leaving every column unclassified — refetch it once.
        if (!catalogHasTimestampDomains(cachedCatalog)) {
            return this.attachTypesAfterCatalogFetch(
                models,
                caseSensitiveMatching,
                'cache_predates_timestamp_domains',
                trackingParams,
            );
        }

        const { knownMissing, unknownMissing } = getMissingCatalogEntries(
            cachedCatalog,
            models,
            caseSensitiveMatching,
        );
        if (unknownMissing.length > 0) {
            return this.attachTypesAfterCatalogFetch(
                models,
                caseSensitiveMatching,
                'cache_miss',
                trackingParams,
            );
        }
        if (
            knownMissing.length > 0 &&
            (await this.haveKnownMissingEntriesChanged(
                models,
                knownMissing,
                caseSensitiveMatching,
                trackingParams,
            ))
        ) {
            return this.attachTypesAfterCatalogFetch(
                models,
                caseSensitiveMatching,
                'known_missing_changed',
                trackingParams,
            );
        }

        try {
            return attachTypesToModels(
                models,
                cachedCatalog,
                true,
                caseSensitiveMatching,
                (diagnostics) =>
                    DbtBaseProjectAdapter.logAttachTypesPhase(
                        'cached_catalog',
                        knownMissing,
                        trackingParams,
                        diagnostics,
                    ),
                knownMissing,
            );
        } catch (e) {
            if (e instanceof MissingCatalogEntryError) {
                return this.attachTypesAfterCatalogFetch(
                    models,
                    caseSensitiveMatching,
                    'cache_miss',
                    trackingParams,
                );
            }
            throw e;
        }
    }

    private async haveKnownMissingEntriesChanged(
        models: DbtModelNode[],
        knownMissing: WarehouseCatalogMissingEntry[],
        caseSensitiveMatching: boolean,
        trackingParams: TrackingParams | undefined,
    ): Promise<boolean> {
        const probeStartedAt = Date.now();
        const probedTables = knownMissing.map(
            ({ database, schema, table }) => ({ database, schema, table }),
        );
        const probedCatalog =
            await this.warehouseClient.getCatalog(probedTables);
        const changed = haveMissingCatalogEntriesChanged(
            probedCatalog,
            models,
            knownMissing,
            caseSensitiveMatching,
        );
        Logger.info('dbt.compile.warehouseCatalogFetch', {
            event: 'dbt.compile.warehouseCatalogFetch',
            projectUuid: trackingParams?.projectUuid ?? null,
            jobUuid: trackingParams?.jobUuid ?? null,
            warehouseType: this.warehouseClient.credentials.type,
            reason: 'known_missing_probe',
            requestedTables: probedTables.length,
            ...DbtBaseProjectAdapter.countMissingEntries(knownMissing),
            changed,
            durationMs: Date.now() - probeStartedAt,
        });
        return changed;
    }

    private async attachTypesAfterCatalogFetch(
        models: DbtModelNode[],
        caseSensitiveMatching: boolean,
        reason:
            | 'no_cache'
            | 'cache_predates_timestamp_domains'
            | 'cache_miss'
            | 'known_missing_changed',
        trackingParams: TrackingParams | undefined,
    ): Promise<DbtModelNode[]> {
        const requestedTables = getSchemaStructureFromDbtModels(models);
        const catalogFetchStartedAt = Date.now();
        const warehouseCatalog = await this.warehouseClient
            .getCatalog(requestedTables)
            .catch((e: unknown) => {
                Logger.error('dbt.compile.warehouseCatalogFetchFailed', {
                    event: 'dbt.compile.warehouseCatalogFetchFailed',
                    projectUuid: trackingParams?.projectUuid ?? null,
                    jobUuid: trackingParams?.jobUuid ?? null,
                    warehouseType: this.warehouseClient.credentials.type,
                    reason,
                    requestedTables: requestedTables.length,
                    error: getErrorMessage(e),
                    durationMs: Date.now() - catalogFetchStartedAt,
                });
                throw e;
            });
        const { unknownMissing: missingEntries } = getMissingCatalogEntries(
            warehouseCatalog,
            models,
            caseSensitiveMatching,
        );
        Logger.info('dbt.compile.warehouseCatalogFetch', {
            event: 'dbt.compile.warehouseCatalogFetch',
            projectUuid: trackingParams?.projectUuid ?? null,
            jobUuid: trackingParams?.jobUuid ?? null,
            warehouseType: this.warehouseClient.credentials.type,
            reason,
            requestedTables: requestedTables.length,
            ...DbtBaseProjectAdapter.countMissingEntries(missingEntries),
            durationMs: Date.now() - catalogFetchStartedAt,
        });
        // Clients only create the sidecar when they classify a column;
        // stamp it (possibly empty) so the staleness check above can't
        // refetch again on domain-less warehouses.
        ensureCatalogTimestampDomainsKey(warehouseCatalog);
        setCatalogMissingEntries(warehouseCatalog, missingEntries);
        if (!agentExecutionContext.getStore()?.agentConnectionExecution)
            await this.cachedWarehouse?.onWarehouseCatalogChange(
                warehouseCatalog,
            );

        return attachTypesToModels(
            models,
            warehouseCatalog,
            false,
            caseSensitiveMatching,
            (diagnostics) =>
                DbtBaseProjectAdapter.logAttachTypesPhase(
                    'refetched_catalog',
                    missingEntries,
                    trackingParams,
                    diagnostics,
                ),
        );
    }

    private static countMissingEntries(
        entries: WarehouseCatalogMissingEntry[],
    ) {
        return {
            knownMissingTables: entries.filter(
                ({ columns }) => columns === null,
            ).length,
            knownMissingColumns: entries.reduce(
                (count, { columns }) => count + (columns?.length ?? 0),
                0,
            ),
        };
    }

    private static logAttachTypesPhase(
        catalogSource: 'cached_catalog' | 'refetched_catalog',
        knownMissing: WarehouseCatalogMissingEntry[],
        trackingParams: TrackingParams | undefined,
        diagnostics: AttachTypesDiagnostics,
    ) {
        Logger.info('dbt.compile.attachTypes', {
            event: 'dbt.compile.attachTypes',
            projectUuid: trackingParams?.projectUuid ?? null,
            jobUuid: trackingParams?.jobUuid ?? null,
            catalogSource,
            ...DbtBaseProjectAdapter.countMissingEntries(knownMissing),
            durationMs: diagnostics.durationMs,
            modelCount: diagnostics.modelCount,
            columnCount: diagnostics.columnCount,
            catalogTableCount: diagnostics.catalogTableCount,
            distinctSchemaCount: diagnostics.schemaPairs.length,
            schemaPairs: diagnostics.schemaPairs.slice(0, 20),
            exactLookups: diagnostics.exactLookups,
            caseInsensitiveLookups: diagnostics.caseInsensitiveLookups,
            missingLookups: diagnostics.missingLookups,
        });
    }

    static _validateDbtModel(
        adapterType: SupportedDbtAdapter,
        models: DbtRawModelNode[],
        manifestVersion: DbtManifestVersion,
        includeModelIdentity: boolean = false,
        allowPartialCompilation: boolean = true,
    ): [DbtModelNode[], ExploreError[]] {
        const validator = new ManifestValidator(manifestVersion);
        return models.reduce(
            ([validModels, invalidModels], model) => {
                const textError = getDbtModelTextError(model);
                if (textError !== null) {
                    if (!allowPartialCompilation) throw textError;
                    const invalid: ExploreError = {
                        name: model.name,
                        label: friendlyName(model.name),
                        ...(includeModelIdentity
                            ? {
                                  dbtModelIdentity: {
                                      sourceUuid:
                                          model.lightdash_source_uuid ?? null,
                                      sourceName:
                                          model.lightdash_source_name ?? null,
                                      packageName: model.package_name,
                                      uniqueId: model.unique_id,
                                      modelName: model.name,
                                      ...(model.version != null
                                          ? {
                                                version: model.version,
                                                latestVersion:
                                                    model.latest_version,
                                            }
                                          : {}),
                                  },
                              }
                            : {}),
                        errors: [
                            {
                                type: InlineErrorType.METADATA_PARSE_ERROR,
                                message: textError.message,
                            },
                        ],
                    };
                    return [validModels, [...invalidModels, invalid]];
                }
                let error: InlineError | undefined;
                // Match against json schema
                const [isValid, errorMessage] = validator.isModelValid(model);
                if (!isValid) {
                    error = {
                        type: InlineErrorType.METADATA_PARSE_ERROR,
                        message: errorMessage,
                    };
                } else if (
                    isValid &&
                    Object.values(model.columns).length <= 0 &&
                    !hasModelAdditionalDimension(model)
                ) {
                    error = {
                        type: InlineErrorType.NO_DIMENSIONS_FOUND,
                        message: 'No dimensions available',
                    };
                }
                if (error) {
                    // Seeds that fail validation are silently skipped —
                    // they're only used as join targets, not standalone explores.
                    if (model.resource_type === 'seed') {
                        return [validModels, invalidModels];
                    }
                    const metaGroups: string[] | undefined = model.meta.groups;
                    const exploreError: ExploreError = {
                        ...(includeModelIdentity
                            ? {
                                  dbtModelIdentity: {
                                      sourceUuid:
                                          model.lightdash_source_uuid ?? null,
                                      sourceName:
                                          model.lightdash_source_name ?? null,
                                      packageName: model.package_name,
                                      uniqueId: model.unique_id,
                                      modelName: model.name,
                                  },
                              }
                            : {}),
                        name: model.name,
                        label: model.meta.label || friendlyName(model.name),
                        groupLabel: model.meta.group_label,
                        ...(metaGroups && metaGroups.length > 0
                            ? { groups: metaGroups }
                            : {}),
                        errors: [error],
                    };
                    return [validModels, [...invalidModels, exploreError]];
                }
                // Fix null databases
                const validatedModel = normaliseModelDatabase(
                    model,
                    adapterType,
                );
                return [[...validModels, validatedModel], invalidModels];
            },
            [[] as DbtModelNode[], [] as ExploreError[]],
        );
    }
}
