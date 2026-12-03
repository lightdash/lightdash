import {
    compileLightdashModels,
    convertLightdashModelsToDbtManifest,
    DbtProjectType,
    DEFAULT_SPOTLIGHT_CONFIG,
    FeatureFlags,
    getLightdashYamlProjectName,
    isExploreError,
    loadLightdashProjectConfig,
    loadProjectContextFile,
    ParameterError,
    ParseError,
    validateGithubToken,
    type Explore,
    type LightdashModelWithSource,
    type LightdashProjectConfig,
    type ProjectContextEntry,
    type WarehouseClient,
} from '@lightdash/common';
import {
    loadLightdashModels,
    NATIVE_MODEL_DIRECTORIES,
} from '@lightdash/common/lightdash/loader';
import fs from 'fs';
import fsp from 'fs/promises';
import os from 'os';
import path from 'path';
import { simpleGit } from 'simple-git';
import {
    createGitCredentialFiles,
    type GitCredentialFiles,
} from '../dbt/gitCredentials';
import { preAggregatePostProcessor } from '../ee/preAggregates/postProcessor';
import {
    type DbtManifestFetchOptions,
    type DbtManifestFetchResult,
    type DbtSourcePreparation,
    type ProjectAdapter,
    type TrackingParams,
} from '../types';
import {
    DEFAULT_BITBUCKET_HOST_DOMAIN,
    DEFAULT_GITHUB_HOST_DOMAIN,
    normalizeCredentialHost,
} from '../utils/credentialDestination';
import { GIT_REPOSITORY_ENVIRONMENT, GitRepository } from './gitRepository';

export class NativeGitProjectAdapter implements ProjectAdapter {
    readonly dbtProjectDir: string;

    private readonly sourcePreparation: DbtSourcePreparation = {
        projectDir: null,
        timings: { gitRefreshMs: null, depsMs: null },
    };

    private readonly localRepositoryDir: string;

    private readonly credentials: GitCredentialFiles;

    private readonly checkout: GitRepository;

    private readonly warehouseClient: WarehouseClient;

    private readonly yamlProjectName: string;

    constructor({
        warehouseClient,
        token,
        repository,
        branch,
        projectSubPath,
        hostDomain,
        provider,
        username,
    }: {
        warehouseClient: WarehouseClient;
        token: string;
        repository: string;
        branch: string;
        projectSubPath: string;
        hostDomain?: string;
        provider: DbtProjectType.GITHUB | DbtProjectType.BITBUCKET;
        username?: string;
    }) {
        if (provider === DbtProjectType.GITHUB) {
            const [valid, error] = validateGithubToken(token);
            if (!valid) {
                throw new ParameterError(error);
            }
        } else if (
            normalizeCredentialHost(
                hostDomain || DEFAULT_BITBUCKET_HOST_DOMAIN,
            ) !== DEFAULT_BITBUCKET_HOST_DOMAIN
        ) {
            throw new ParameterError(
                'Native Bitbucket projects require Bitbucket Cloud',
            );
        }
        const subPath = projectSubPath.replace(/^\/+/, '');
        if (subPath.split('/').includes('..') || subPath.includes('\\')) {
            throw new ParameterError(
                'Project subdirectory must stay within the Git repository',
            );
        }
        const host =
            provider === DbtProjectType.BITBUCKET
                ? DEFAULT_BITBUCKET_HOST_DOMAIN
                : hostDomain || DEFAULT_GITHUB_HOST_DOMAIN;
        this.credentials = createGitCredentialFiles({
            host,
            token,
            username:
                provider === DbtProjectType.BITBUCKET
                    ? username || 'x-bitbucket-api-token-auth'
                    : 'lightdash',
        });
        this.localRepositoryDir = fs.mkdtempSync(
            path.join(os.tmpdir(), 'native_git_'),
        );
        this.dbtProjectDir = path.join(this.localRepositoryDir, subPath);
        this.yamlProjectName = getLightdashYamlProjectName(
            `${repository}/${subPath}`,
        );
        this.warehouseClient = warehouseClient;
        this.checkout = new GitRepository(
            simpleGit({
                allowEnvironment: [
                    ...GIT_REPOSITORY_ENVIRONMENT,
                    'GIT_CONFIG_GLOBAL',
                ],
                unsafe: { allowUnsafeConfigPaths: true },
            }).env('GIT_CONFIG_GLOBAL', this.credentials.configPath),
            this.localRepositoryDir,
            `https://${host}/${repository}.git`,
            repository,
            branch,
            { GIT_CONFIG_GLOBAL: this.credentials.configPath },
        );
    }

    private async assertWithinCheckout(filePath: string): Promise<void> {
        const relativePath = path.relative(
            await fsp.realpath(this.localRepositoryDir),
            await fsp.realpath(filePath),
        );
        if (
            relativePath === '..' ||
            relativePath.startsWith(`..${path.sep}`) ||
            path.isAbsolute(relativePath)
        ) {
            throw new ParameterError(
                'Native project files must stay within the Git repository',
            );
        }
    }

    private async readConfigFile(name: string): Promise<string | null> {
        const filePath = path.join(this.dbtProjectDir, name);
        try {
            await this.assertWithinCheckout(filePath);
            return await fsp.readFile(filePath, 'utf8');
        } catch (error) {
            if (
                error instanceof Error &&
                'code' in error &&
                error.code === 'ENOENT'
            )
                return null;
            throw error;
        }
    }

    async getLightdashProjectConfig(): Promise<LightdashProjectConfig> {
        const contents = await this.readConfigFile('lightdash.config.yml');
        return contents === null
            ? { spotlight: DEFAULT_SPOTLIGHT_CONFIG }
            : loadLightdashProjectConfig(contents);
    }

    async getProjectContext(): Promise<ProjectContextEntry[]> {
        const contents = await this.readConfigFile(
            'lightdash.project_context.yml',
        );
        return contents === null ? [] : loadProjectContextFile(contents);
    }

    async compileAllExplores(
        _trackingParams?: TrackingParams,
        loadSources = false,
        _allowPartialCompilation = true,
        signal?: AbortSignal,
    ): Promise<Explore[]> {
        const models = await this.loadModels(signal);
        const explores = await compileLightdashModels({
            models,
            warehouseSqlBuilder: this.warehouseClient,
            lightdashProjectConfig: await this.getLightdashProjectConfig(),
            loadSources,
            allowPartialCompilation: false,
            disableTimestampConversion:
                this.warehouseClient.credentials.type === 'snowflake' &&
                this.warehouseClient.credentials.disableTimestampConversion ===
                    true,
            postProcessors: [preAggregatePostProcessor],
        });
        const failures = explores.filter(isExploreError);
        if (failures.length > 0) {
            throw new ParseError(
                `Native YAML compilation failed: ${failures.map((explore) => `${explore.name}: ${explore.errors.map((error) => error.message).join('; ')}`).join('\n')}`,
            );
        }
        return explores.filter(
            (explore): explore is Explore => !isExploreError(explore),
        );
    }

    private async loadModels(
        signal?: AbortSignal,
        { withOtherSources = false }: { withOtherSources?: boolean } = {},
    ): Promise<LightdashModelWithSource[]> {
        if (signal) await this.checkout.refresh(signal);
        else await this.checkout.refresh();
        await this.assertWithinCheckout(this.dbtProjectDir);
        const models = await loadLightdashModels(
            this.dbtProjectDir,
            {},
            { skipDirectoriesWithoutModels: withOtherSources },
        );
        if (models.length === 0) {
            throw new ParseError(
                withOtherSources
                    ? await this.describeMissingModels()
                    : 'No native Lightdash models found. Add model YAML files under models/ or lightdash/models/ in the configured project subdirectory.',
            );
        }
        return models;
    }

    private async describeMissingModels(): Promise<string> {
        const folders = await Promise.all(
            NATIVE_MODEL_DIRECTORIES.map(async (directory) => {
                const stats = await fsp
                    .stat(path.join(this.dbtProjectDir, directory))
                    .catch(() => null);
                const name = `${directory}/`;
                return stats?.isDirectory()
                    ? `${name} has no Lightdash model files`
                    : `${name} does not exist`;
            }),
        );
        const lookedIn = NATIVE_MODEL_DIRECTORIES.map(
            (directory) => `${directory}/`,
        ).join(' and ');
        return `No Lightdash models found. Looked in ${lookedIn} in the configured project subdirectory. ${folders.join(', and ')}. A Lightdash model file is a YAML file with "type: model".`;
    }

    async prepareExploreStream(
        trackingParams?: TrackingParams,
        loadSources = false,
    ): Promise<AsyncIterable<Explore>> {
        const explores = await this.compileAllExplores(
            trackingParams,
            loadSources,
        );
        return (async function* stream() {
            yield* explores;
        })();
    }

    async test(options?: {
        signal?: AbortSignal;
        compilesWithOtherSources?: boolean;
    }): Promise<void> {
        if (options?.compilesWithOtherSources)
            await this.loadModels(options.signal, {
                withOtherSources: true,
            });
        else if (options?.signal)
            await this.compileAllExplores(
                undefined,
                false,
                true,
                options.signal,
            );
        else await this.compileAllExplores();
        await this.warehouseClient.test();
    }

    // eslint-disable-next-line class-methods-use-this
    async getDbtPackages(): Promise<undefined> {
        return undefined;
    }

    async prepareDbtSource(_options?: {
        signal?: AbortSignal;
    }): Promise<DbtSourcePreparation> {
        return this.sourcePreparation;
    }

    async getDbtManifest(
        options?: DbtManifestFetchOptions,
    ): Promise<DbtManifestFetchResult> {
        await this.prepareDbtSource(
            options?.signal ? { signal: options.signal } : undefined,
        );
        if (!options?.allowLightdashYaml) {
            throw new ParameterError(
                `Lightdash YAML sources next to other sources need the feature flag "${FeatureFlags.IndividualDbtSourceCompile}".`,
            );
        }
        const refreshStartedAt = Date.now();
        const models = await this.loadModels(options.signal, {
            withOtherSources: true,
        });
        const gitRefreshMs = Date.now() - refreshStartedAt;
        const manifestStartedAt = Date.now();
        const manifest = convertLightdashModelsToDbtManifest({
            models,
            adapterType: this.warehouseClient.getAdapterType(),
            projectName: this.yamlProjectName,
        });
        return {
            manifest,
            timings: {
                gitRefreshMs,
                depsMs: null,
                manifestMs: Date.now() - manifestStartedAt,
            },
        };
    }

    async releaseDisk(options?: { keepProject?: boolean }): Promise<void> {
        if (options?.keepProject) return;
        await this.destroy();
    }

    async destroy(): Promise<void> {
        try {
            await fsp.rm(this.localRepositoryDir, {
                recursive: true,
                force: true,
            });
        } finally {
            await fsp.rm(this.credentials.directory, {
                recursive: true,
                force: true,
            });
        }
    }
}
