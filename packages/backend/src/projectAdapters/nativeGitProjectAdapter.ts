import {
    compileLightdashModels,
    DbtProjectType,
    DEFAULT_SPOTLIGHT_CONFIG,
    isExploreError,
    loadLightdashProjectConfig,
    loadProjectContextFile,
    ParameterError,
    ParseError,
    validateGithubToken,
    type Explore,
    type LightdashProjectConfig,
    type ProjectContextEntry,
    type WarehouseClient,
} from '@lightdash/common';
import { loadLightdashModels } from '@lightdash/common/lightdash/loader';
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
import { assertYamlParses } from './projectFiles';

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
        this.warehouseClient = warehouseClient;
        this.checkout = new GitRepository(
            simpleGit({
                allowEnvironment: GIT_REPOSITORY_ENVIRONMENT,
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
        if (contents === null) return { spotlight: DEFAULT_SPOTLIGHT_CONFIG };
        assertYamlParses('lightdash.config.yml', contents);
        return loadLightdashProjectConfig(contents);
    }

    async getProjectContext(): Promise<ProjectContextEntry[]> {
        const contents = await this.readConfigFile(
            'lightdash.project_context.yml',
        );
        if (contents === null) return [];
        assertYamlParses('lightdash.project_context.yml', contents);
        return loadProjectContextFile(contents);
    }

    async compileAllExplores(
        _trackingParams?: TrackingParams,
        loadSources = false,
        _allowPartialCompilation = true,
        signal?: AbortSignal,
    ): Promise<Explore[]> {
        if (signal) await this.checkout.refresh(signal);
        else await this.checkout.refresh();
        await this.assertWithinCheckout(this.dbtProjectDir);
        const models = await loadLightdashModels(this.dbtProjectDir);
        if (models.length === 0) {
            throw new ParseError(
                'No native Lightdash models found. Add model YAML files under models/ or lightdash/models/ in the configured project subdirectory.',
            );
        }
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

    async test(options?: { signal?: AbortSignal }): Promise<void> {
        if (options?.signal)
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

    async getDbtManifest(options?: DbtManifestFetchOptions): Promise<never> {
        await this.prepareDbtSource(
            options?.signal ? { signal: options.signal } : undefined,
        );
        throw new ParameterError(
            'Native YAML projects cannot be combined with additional dbt sources.',
        );
    }

    async releaseDisk(): Promise<void> {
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
