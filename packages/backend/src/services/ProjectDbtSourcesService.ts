import { subject } from '@casl/ability';
import {
    AlreadyExistsError,
    ApiCreateProjectDbtSource,
    ApiUpdateProjectDbtSource,
    DbtProjectConfig,
    DbtProjectConfigWithOptionalSecrets,
    DbtProjectType,
    EMPTY_WAREHOUSE_LOCATION,
    FeatureFlags,
    ForbiddenError,
    getDbtEnvironmentVariableKeyError,
    getErrorMessage,
    getWarehouseLocation,
    normalizeWarehouseLocation,
    ParameterError,
    ProjectCliDeployedExplores,
    ProjectDbtSource,
    ProjectDbtSourceSummary,
    ProjectDbtSourceWithConnection,
    sensitiveDbtCredentialsFieldNames,
    UnexpectedServerError,
    validateGithubToken,
    validateProjectDbtSourceName,
    validateWarehouseLocation,
    type Account,
    type DbtManifest,
    type Project,
    type WarehouseLocation,
} from '@lightdash/common';
import { isEqual } from 'es-toolkit/compat';
import { type Knex } from 'knex';
import { LightdashAnalytics } from '../analytics/LightdashAnalytics';
import { isLocalDbtEnabled } from '../config/localDbtAvailability';
import { LightdashConfig } from '../config/parseConfig';
import { GithubAppInstallationsModel } from '../models/GithubAppInstallations/GithubAppInstallationsModel';
import { ProjectDbtSourcesModel } from '../models/ProjectDbtSourcesModel';
import { ProjectModel } from '../models/ProjectModel/ProjectModel';
import { assertGithubInstallationResolved } from '../projectAdapters/githubAuthorization';
import { validateDbtSourceManifest } from '../projectAdapters/sourceFailureIsolation';
import { type SchedulerClient } from '../scheduler/SchedulerClient';
import { hasSameDbtCredentialDestination } from '../utils/credentialDestination';
import { omitDbtEnvironment } from '../utils/dbtProjectConfig';
import { BaseService } from './BaseService';
import { type FeatureFlagService } from './FeatureFlag/FeatureFlagService';
import { isPerSourceCompileSourceType } from './perSourceCompileState';
import { applyCurrentGithubInstallationId } from './ProjectService/resolveGithubInstallationId';

type ProjectDbtSourcesServiceArguments = {
    lightdashConfig: LightdashConfig;
    analytics: LightdashAnalytics;
    projectModel: ProjectModel;
    projectDbtSourcesModel: ProjectDbtSourcesModel;
    githubAppInstallationsModel: GithubAppInstallationsModel;
    featureFlagService: Pick<FeatureFlagService, 'get'>;
    getSchedulerClient?: () => Pick<
        SchedulerClient,
        'generateValidation' | 'indexCatalog'
    >;
};

type SourceWriteContext = {
    trx: Knex;
    individualDbtSourceCompile: boolean;
};

type Settled<T> = { ok: true; value: T } | { ok: false; error: unknown };

const settle = <T>(run: Promise<T>): Promise<Settled<T>> =>
    run.then(
        (value): Settled<T> => ({ ok: true, value }),
        (error: unknown): Settled<T> => ({ ok: false, error }),
    );

const settledValue = <T>(settled: Settled<T>): T => {
    if (!settled.ok) throw settled.error;
    return settled.value;
};

type SourceUpdateChecks = {
    project: Project;
    sourceType: Settled<void> | null;
    warehouseLocation: Settled<WarehouseLocation | undefined>;
};

const assertProjectDbtSourceName = (name: string): void => {
    const validationError = validateProjectDbtSourceName(name);
    if (validationError) throw new ParameterError(validationError);
};

/**
 * Manages the additional dbt sources connected to a project (PROD-7484). The
 * primary source is the project's own dbt_connection and is listed (synthesised)
 * but cannot be added or removed here.
 */
export class ProjectDbtSourcesService extends BaseService {
    private readonly lightdashConfig: LightdashConfig;

    private readonly analytics: LightdashAnalytics;

    private readonly projectModel: ProjectModel;

    private readonly projectDbtSourcesModel: ProjectDbtSourcesModel;

    private readonly githubAppInstallationsModel: GithubAppInstallationsModel;

    private readonly featureFlagService: Pick<FeatureFlagService, 'get'>;

    private readonly getSchedulerClient: ProjectDbtSourcesServiceArguments['getSchedulerClient'];

    constructor(args: ProjectDbtSourcesServiceArguments) {
        super();
        this.lightdashConfig = args.lightdashConfig;
        this.analytics = args.analytics;
        this.projectModel = args.projectModel;
        this.projectDbtSourcesModel = args.projectDbtSourcesModel;
        this.githubAppInstallationsModel = args.githubAppInstallationsModel;
        this.featureFlagService = args.featureFlagService;
        this.getSchedulerClient = args.getSchedulerClient;
    }

    private async assertSupportedSourceType(
        account: Account,
        organizationUuid: string,
        type: DbtProjectType,
    ): Promise<void> {
        if (type === DbtProjectType.GITHUB || type === DbtProjectType.BITBUCKET)
            return;
        if (
            (isPerSourceCompileSourceType(type) ||
                type === DbtProjectType.NONE ||
                type === DbtProjectType.MANIFEST) &&
            (await this.isIndividualDbtSourceCompileEnabled(
                account,
                organizationUuid,
            ))
        ) {
            if (
                type === DbtProjectType.DBT &&
                !isLocalDbtEnabled(this.lightdashConfig)
            )
                throw new ParameterError(
                    'This server does not allow a local dbt project as a source',
                );
            return;
        }
        if (type === DbtProjectType.MANIFEST) {
            const { enabled } = await this.featureFlagService.get({
                user: { userUuid: account.user.id, organizationUuid },
                featureFlagId: FeatureFlags.MixedWarehouseConnections,
            });
            if (enabled) return;
        }
        throw new ParameterError(
            'Additional dbt sources currently support GitHub and Bitbucket connections only',
        );
    }

    private static assertLightdashYamlSupported(
        dbtConnection: DbtProjectConfigWithOptionalSecrets,
    ): void {
        if (
            isPerSourceCompileSourceType(dbtConnection.type) &&
            (dbtConnection as { semanticLayer?: string }).semanticLayer ===
                'lightdash'
        )
            throw new ParameterError(
                'Lightdash YAML models need a GitHub or Bitbucket source',
            );
    }

    private static requireSourceCredentials(
        dbtConnection: DbtProjectConfigWithOptionalSecrets,
    ): DbtProjectConfig {
        switch (dbtConnection.type) {
            case DbtProjectType.BITBUCKET: {
                if (!dbtConnection.username?.trim()) {
                    throw new ParameterError(
                        'A Bitbucket dbt source needs a username',
                    );
                }
                const { personal_access_token: personalAccessToken } =
                    dbtConnection;
                if (!personalAccessToken) {
                    throw new ParameterError(
                        'A Bitbucket dbt source needs an API token. Enter the token again when you change the repository, username or host.',
                    );
                }
                return {
                    ...dbtConnection,
                    personal_access_token: personalAccessToken,
                };
            }
            case DbtProjectType.GITLAB: {
                const { personal_access_token: personalAccessToken } =
                    dbtConnection;
                if (!personalAccessToken)
                    throw new ParameterError(
                        'A GitLab source needs a personal access token. Enter the token again when you change the host or repository.',
                    );
                return {
                    ...dbtConnection,
                    personal_access_token: personalAccessToken,
                };
            }
            case DbtProjectType.AZURE_DEVOPS: {
                const { personal_access_token: personalAccessToken } =
                    dbtConnection;
                if (!personalAccessToken)
                    throw new ParameterError(
                        'An Azure DevOps source needs a personal access token. Enter the token again when you change the organization, project or repository.',
                    );
                return {
                    ...dbtConnection,
                    personal_access_token: personalAccessToken,
                };
            }
            case DbtProjectType.DBT_CLOUD_IDE: {
                const { api_key: apiKey } = dbtConnection;
                if (!apiKey)
                    throw new ParameterError(
                        'A dbt Cloud source needs an API key. Enter the key again when you change the environment or the discovery API endpoint.',
                    );
                return { ...dbtConnection, api_key: apiKey };
            }
            case DbtProjectType.NONE:
                return { type: DbtProjectType.NONE };
            case DbtProjectType.MANIFEST: {
                const { manifest } = dbtConnection;
                if (manifest === undefined)
                    throw new ParameterError(
                        'A manifest source needs the manifest JSON',
                    );
                return { ...dbtConnection, manifest };
            }
            default:
                return dbtConnection;
        }
    }

    private static assertValidManifest(
        dbtConnection: DbtProjectConfigWithOptionalSecrets,
    ): void {
        if (dbtConnection.type !== DbtProjectType.MANIFEST) return;
        if (!dbtConnection.manifest?.trim())
            throw new ParameterError(
                'A manifest source needs the manifest JSON',
            );
        let manifest: unknown;
        try {
            manifest = JSON.parse(dbtConnection.manifest);
        } catch {
            throw new ParameterError('The manifest is not valid JSON');
        }
        try {
            validateDbtSourceManifest(manifest as DbtManifest);
        } catch (error) {
            throw new ParameterError(getErrorMessage(error));
        }
    }

    private static keepStoredManifest(
        incoming: DbtProjectConfigWithOptionalSecrets,
        stored: DbtProjectConfig,
    ): DbtProjectConfigWithOptionalSecrets {
        if (
            incoming.type !== DbtProjectType.MANIFEST ||
            incoming.manifest !== undefined ||
            stored.type !== DbtProjectType.MANIFEST
        )
            return incoming;
        return { ...incoming, manifest: stored.manifest };
    }

    private static withoutManifest(
        config: DbtProjectConfig | null,
    ): DbtProjectConfig | null {
        if (config?.type !== DbtProjectType.MANIFEST) return config;
        const { manifest, ...withoutManifestText } = config;
        return withoutManifestText as DbtProjectConfig;
    }

    private static sourceCredentialScope(
        config: DbtProjectConfigWithOptionalSecrets,
    ): unknown[] {
        switch (config.type) {
            case DbtProjectType.GITLAB:
                return [config.repository];
            case DbtProjectType.AZURE_DEVOPS:
                return [config.organization, config.project, config.repository];
            case DbtProjectType.DBT_CLOUD_IDE:
                return [String(config.environment_id)];
            default:
                return [];
        }
    }

    private static mergeStoredSourceSecrets(
        incoming: DbtProjectConfigWithOptionalSecrets,
        stored: DbtProjectConfig,
    ): DbtProjectConfigWithOptionalSecrets {
        if (
            !isEqual(
                ProjectDbtSourcesService.sourceCredentialScope(incoming),
                ProjectDbtSourcesService.sourceCredentialScope(stored),
            )
        )
            return incoming;
        return ProjectDbtSourcesService.keepEmptyGithubToken(
            ProjectModel.mergeMissingDbtConfigSecrets(incoming, stored),
            stored,
        );
    }

    /**
     * The git-backed identity of a connection (repo, branch, subfolder). These
     * fields are not credentials, so they are safe to expose in summaries. Null
     * for non-git connections (local, dbt cloud, none, manifest).
     */
    private static gitIdentity(config: DbtProjectConfig | null): {
        repository: string | null;
        branch: string | null;
        projectSubPath: string | null;
        semanticLayer?: 'dbt' | 'lightdash';
    } {
        if (
            config &&
            (config.type === DbtProjectType.GITHUB ||
                config.type === DbtProjectType.BITBUCKET)
        ) {
            return {
                repository: config.repository,
                branch: config.branch,
                projectSubPath: config.project_sub_path,
                semanticLayer:
                    config.semanticLayer === 'lightdash' ? 'lightdash' : 'dbt',
            };
        }
        if (
            config &&
            (config.type === DbtProjectType.GITLAB ||
                config.type === DbtProjectType.AZURE_DEVOPS)
        ) {
            return {
                repository: config.repository,
                branch: config.branch,
                projectSubPath: config.project_sub_path,
                semanticLayer: 'dbt',
            };
        }
        return { repository: null, branch: null, projectSubPath: null };
    }

    private static keepEmptyGithubToken(
        merged: DbtProjectConfigWithOptionalSecrets,
        stored: DbtProjectConfig,
    ): DbtProjectConfigWithOptionalSecrets {
        if (
            merged.type !== DbtProjectType.GITHUB ||
            stored.type !== DbtProjectType.GITHUB ||
            merged.authorization_method === 'installation_id' ||
            merged.personal_access_token !== undefined ||
            stored.personal_access_token !== '' ||
            !hasSameDbtCredentialDestination(merged, stored)
        )
            return merged;
        return { ...merged, personal_access_token: '' };
    }

    /**
     * Removes sensitive dbt credentials (tokens, keys) from a connection so it
     * can be returned to the client for editing. The stripped secrets are
     * preserved on update via ProjectModel.mergeMissingDbtConfigSecrets.
     */
    private static stripDbtSecrets(
        config: DbtProjectConfig | null,
    ): DbtProjectConfig | null {
        if (!config) {
            return null;
        }
        const stripped: Record<string, unknown> = { ...config };
        sensitiveDbtCredentialsFieldNames.forEach((key) => {
            delete stripped[key];
        });
        return stripped as unknown as DbtProjectConfig;
    }

    private static sourceIdentity(
        config: DbtProjectConfig | null,
    ): ReturnType<typeof ProjectDbtSourcesService.gitIdentity> {
        if (config?.type === DbtProjectType.DBT_CLOUD_IDE)
            return {
                repository: null,
                branch: null,
                projectSubPath: null,
                semanticLayer: 'dbt',
            };
        if (config?.type === DbtProjectType.DBT)
            return {
                repository: null,
                branch: null,
                projectSubPath: config.project_dir ?? null,
                semanticLayer: 'dbt',
            };
        return ProjectDbtSourcesService.gitIdentity(config);
    }

    private static toSummary(
        source: ProjectDbtSource,
    ): ProjectDbtSourceSummary {
        return {
            projectDbtSourceUuid: source.projectDbtSourceUuid,
            name: source.name,
            isPrimary: source.isPrimary,
            precedence: source.precedence,
            type: source.dbtConnection?.type ?? null,
            warehouseLocation: source.warehouseLocation,
            hasCredentialError: source.hasCredentialError,
            ...ProjectDbtSourcesService.sourceIdentity(source.dbtConnection),
        };
    }

    private static validateDbtEnvironmentVariables(
        dbtConnection: DbtProjectConfigWithOptionalSecrets,
    ): void {
        if (!('environment' in dbtConnection) || !dbtConnection.environment) {
            return;
        }

        dbtConnection.environment.forEach(({ key }) => {
            const error = getDbtEnvironmentVariableKeyError(key);
            if (error) {
                throw new ParameterError(error);
            }
        });
    }

    /**
     * Reject a location the project's warehouse cannot express while the user is
     * still looking at the form, rather than at the next deploy.
     */
    private async resolveWarehouseLocation(
        projectUuid: string,
        warehouseLocation: WarehouseLocation | undefined,
        warehouseConnectionUuid: string | null,
    ): Promise<WarehouseLocation | undefined> {
        if (!warehouseLocation) {
            return undefined;
        }
        const location = normalizeWarehouseLocation(warehouseLocation);
        const connection =
            warehouseConnectionUuid === null
                ? (await this.projectModel.get(projectUuid)).warehouseConnection
                : await this.projectModel.getWarehouseConnectionForBinding(
                      projectUuid,
                      { kind: 'connection', warehouseConnectionUuid },
                  );
        if (connection) validateWarehouseLocation(connection, location);
        return location;
    }

    private static validateGithubPersonalAccessToken(
        dbtConnection: DbtProjectConfigWithOptionalSecrets,
    ): void {
        if (
            dbtConnection.type !== DbtProjectType.GITHUB ||
            !dbtConnection.personal_access_token
        ) {
            return;
        }
        const [isValid, error] = validateGithubToken(
            dbtConnection.personal_access_token,
        );
        if (!isValid) {
            throw new ParameterError(error);
        }
    }

    /**
     * Same rule as saving the project's own connection: a GitHub App source
     * takes the org's current installation id when the org has one, and a
     * source left without any installation id is refused, so it can never be
     * stored as "OAuth, installation empty" (PROD-11711).
     */
    private async resolveGithubInstallationForSave(
        dbtConnection: DbtProjectConfig,
        organizationUuid: string,
        database?: Knex,
    ): Promise<DbtProjectConfig> {
        if (
            dbtConnection.type !== DbtProjectType.GITHUB ||
            dbtConnection.authorization_method !== 'installation_id'
        ) {
            return dbtConnection;
        }
        const resolved = applyCurrentGithubInstallationId(
            dbtConnection,
            await this.githubAppInstallationsModel.findInstallationId(
                organizationUuid,
                database,
            ),
        );
        assertGithubInstallationResolved(resolved);
        return resolved;
    }

    private async isIndividualDbtSourceCompileEnabled(
        account: Account,
        organizationUuid: string,
    ): Promise<boolean> {
        const { enabled } = await this.featureFlagService.get({
            user: { userUuid: account.user.id, organizationUuid },
            featureFlagId: FeatureFlags.IndividualDbtSourceCompile,
        });
        return enabled;
    }

    private async isManifestSourceUnderIndividualCompile(
        account: Account,
        organizationUuid: string,
        dbtConnection: DbtProjectConfigWithOptionalSecrets | undefined,
    ): Promise<boolean> {
        return (
            dbtConnection?.type === DbtProjectType.MANIFEST &&
            this.isIndividualDbtSourceCompileEnabled(account, organizationUuid)
        );
    }

    private async hasNoProjectDbtSource(
        projectUuid: string,
        { trx, individualDbtSourceCompile }: SourceWriteContext,
    ): Promise<boolean> {
        if (!individualDbtSourceCompile) return false;
        return (
            (await this.projectModel.getDbtConnectionType(projectUuid, trx)) ===
            DbtProjectType.NONE
        );
    }

    private async assertNotRemovedFirstSourceName(
        projectUuid: string,
        name: string,
        removedFirstSourceName: string,
        { trx, individualDbtSourceCompile }: SourceWriteContext,
    ): Promise<void> {
        if (name !== removedFirstSourceName) return;
        if (!individualDbtSourceCompile) return;
        if (
            !(await this.projectModel.hasPrimaryExploreNameAllocations(
                projectUuid,
                trx,
            ))
        )
            return;
        throw new AlreadyExistsError(
            `The name "${name}" belongs to the first source of this project, which was removed. Choose another name for this source.`,
        );
    }

    private async checkProjectAccess(
        account: Account,
        projectUuid: string,
        action: 'view' | 'manage',
    ): Promise<string> {
        const { organizationUuid, name: projectName } =
            await this.projectModel.getSummary(projectUuid);
        const auditedAbility = this.createAuditedAbility(account);
        if (
            auditedAbility.cannot(
                action,
                subject('Project', {
                    organizationUuid,
                    projectUuid,
                    metadata: { projectUuid, projectName },
                }),
            )
        ) {
            throw new ForbiddenError();
        }
        return organizationUuid;
    }

    async getProjectDbtSources(
        account: Account,
        projectUuid: string,
    ): Promise<ProjectDbtSourceSummary[]> {
        const organizationUuid = await this.checkProjectAccess(
            account,
            projectUuid,
            'view',
        );
        const [project, identity, sources] = await Promise.all([
            this.projectModel.get(projectUuid),
            this.projectModel.getDbtSourceIdentity(projectUuid),
            this.projectDbtSourcesModel.getSources(projectUuid),
        ]);
        if (
            project.dbtConnection.type === DbtProjectType.NONE &&
            (await this.isIndividualDbtSourceCompileEnabled(
                account,
                organizationUuid,
            ))
        ) {
            return sources.map(ProjectDbtSourcesService.toSummary);
        }
        // The primary source is the project's own dbt_connection (precedence 0),
        // synthesised here rather than stored as a row.
        const primary: ProjectDbtSourceSummary = {
            projectDbtSourceUuid: identity.dbtSourceUuid,
            name: identity.dbtSourceName,
            isPrimary: true,
            precedence: 0,
            type: project.dbtConnection.type,
            warehouseLocation: project.warehouseConnection
                ? getWarehouseLocation(project.warehouseConnection)
                : EMPTY_WAREHOUSE_LOCATION,
            hasCredentialError: false,
            ...ProjectDbtSourcesService.gitIdentity(project.dbtConnection),
        };
        return [primary, ...sources.map(ProjectDbtSourcesService.toSummary)];
    }

    async getCliDeployedExplores(
        account: Account,
        projectUuid: string,
    ): Promise<ProjectCliDeployedExplores | null> {
        const organizationUuid = await this.checkProjectAccess(
            account,
            projectUuid,
            'view',
        );
        if (
            !(await this.isIndividualDbtSourceCompileEnabled(
                account,
                organizationUuid,
            ))
        )
            return null;
        const project = await this.projectModel.get(projectUuid);
        if (project.dbtConnection.type !== DbtProjectType.NONE) return null;
        const identity =
            await this.projectModel.getDbtSourceIdentity(projectUuid);
        const exploreCount =
            await this.projectModel.countCachedExploresForDbtSource(
                projectUuid,
                identity.dbtSourceUuid,
            );
        return exploreCount > 0 ? { exploreCount } : null;
    }

    async createProjectDbtSource(
        account: Account,
        projectUuid: string,
        data: ApiCreateProjectDbtSource,
    ): Promise<ProjectDbtSourceSummary> {
        const organizationUuid = await this.checkProjectAccess(
            account,
            projectUuid,
            'manage',
        );
        assertProjectDbtSourceName(data.name);
        await this.assertSupportedSourceType(
            account,
            organizationUuid,
            data.dbtConnection.type,
        );
        if (
            await this.isManifestSourceUnderIndividualCompile(
                account,
                organizationUuid,
                data.dbtConnection,
            )
        )
            ProjectDbtSourcesService.assertValidManifest(data.dbtConnection);
        ProjectDbtSourcesService.assertLightdashYamlSupported(
            data.dbtConnection,
        );
        ProjectDbtSourcesService.validateGithubPersonalAccessToken(
            data.dbtConnection,
        );
        ProjectDbtSourcesService.validateDbtEnvironmentVariables(
            data.dbtConnection,
        );
        const dbtConnection = await this.resolveGithubInstallationForSave(
            ProjectDbtSourcesService.requireSourceCredentials(
                data.dbtConnection,
            ),
            organizationUuid,
        );
        const warehouseLocation = await this.resolveWarehouseLocation(
            projectUuid,
            data.warehouseLocation,
            null,
        );
        const individualDbtSourceCompile =
            await this.isIndividualDbtSourceCompileEnabled(
                account,
                organizationUuid,
            );
        return this.projectModel.runInDbtSourceWriteLock(projectUuid, (trx) =>
            this.addSourceInWriteOrder(
                account,
                organizationUuid,
                projectUuid,
                data.name,
                dbtConnection,
                warehouseLocation,
                { trx, individualDbtSourceCompile },
            ),
        );
    }

    private async addSourceInWriteOrder(
        account: Account,
        organizationUuid: string,
        projectUuid: string,
        name: string,
        dbtConnection: DbtProjectConfig,
        warehouseLocation: WarehouseLocation | undefined,
        writeContext: SourceWriteContext,
    ): Promise<ProjectDbtSourceSummary> {
        const hasNoProjectDbtSource = await this.hasNoProjectDbtSource(
            projectUuid,
            writeContext,
        );
        const identity = await this.projectModel.getDbtSourceIdentity(
            projectUuid,
            writeContext.trx,
        );
        if (!hasNoProjectDbtSource && name === identity.dbtSourceName) {
            throw new AlreadyExistsError(
                `A dbt source named "${identity.dbtSourceName}" already exists on this project`,
            );
        }
        if (hasNoProjectDbtSource)
            await this.assertNotRemovedFirstSourceName(
                projectUuid,
                name,
                identity.dbtSourceName,
                writeContext,
            );
        const existing = await this.projectDbtSourcesModel.getSources(
            projectUuid,
            writeContext.trx,
        );
        // Append after the highest existing precedence (primary is 0).
        const precedence =
            existing.reduce(
                (max, source) => Math.max(max, source.precedence),
                0,
            ) + 1;
        const created = await this.projectDbtSourcesModel.createSource(
            projectUuid,
            {
                name,
                isPrimary: false,
                precedence,
                dbtConnection,
                warehouseLocation:
                    warehouseLocation ?? EMPTY_WAREHOUSE_LOCATION,
            },
            writeContext.trx,
        );
        this.analytics.track({
            event: 'dbt_source_added',
            userId: account.user?.id,
            properties: {
                organizationId: organizationUuid,
                projectId: projectUuid,
                dbtSourceCount:
                    existing.length + (hasNoProjectDbtSource ? 1 : 2),
            },
        });
        return ProjectDbtSourcesService.toSummary(created);
    }

    async getProjectDbtSource(
        account: Account,
        projectUuid: string,
        projectDbtSourceUuid: string,
    ): Promise<ProjectDbtSourceWithConnection> {
        const organizationUuid = await this.checkProjectAccess(
            account,
            projectUuid,
            'view',
        );
        const canManageProject = this.createAuditedAbility(account).can(
            'manage',
            subject('Project', { organizationUuid, projectUuid }),
        );
        const source =
            await this.projectDbtSourcesModel.getSource(projectDbtSourceUuid);
        if (source.projectUuid !== projectUuid) {
            throw new ForbiddenError(
                'This dbt source does not belong to the project',
            );
        }
        // Listing tolerates a credential error (other sources still load), but
        // fetching this one source for editing genuinely cannot proceed without
        // its connection — fail clearly, naming the source, instead of
        // returning an unusable blank form.
        if (source.hasCredentialError) {
            throw new UnexpectedServerError(
                `Could not load credentials for dbt source "${source.name}" — remove it and add it again with a fresh connection.`,
            );
        }
        const strippedConnection = ProjectDbtSourcesService.stripDbtSecrets(
            source.dbtConnection,
        );
        const dbtConnection =
            strippedConnection?.type === DbtProjectType.MANIFEST &&
            (await this.isIndividualDbtSourceCompileEnabled(
                account,
                organizationUuid,
            ))
                ? ProjectDbtSourcesService.withoutManifest(strippedConnection)
                : strippedConnection;
        return {
            ...ProjectDbtSourcesService.toSummary(source),
            dbtConnection:
                canManageProject || !dbtConnection
                    ? dbtConnection
                    : omitDbtEnvironment(dbtConnection),
        };
    }

    async updateProjectDbtSource(
        account: Account,
        projectUuid: string,
        projectDbtSourceUuid: string,
        data: ApiUpdateProjectDbtSource,
    ): Promise<ProjectDbtSourceSummary> {
        const organizationUuid = await this.checkProjectAccess(
            account,
            projectUuid,
            'manage',
        );
        const individualDbtSourceCompile =
            await this.isIndividualDbtSourceCompileEnabled(
                account,
                organizationUuid,
            );
        const checks: SourceUpdateChecks = {
            project: await this.projectModel.get(projectUuid),
            sourceType: data.dbtConnection
                ? await settle(
                      this.assertSupportedSourceType(
                          account,
                          organizationUuid,
                          data.dbtConnection.type,
                      ),
                  )
                : null,
            warehouseLocation: await settle(
                this.resolveUpdatedWarehouseLocation(
                    projectUuid,
                    projectDbtSourceUuid,
                    data.warehouseLocation,
                ),
            ),
        };
        return this.projectModel.runInDbtSourceWriteLock(projectUuid, (trx) =>
            this.updateSourceInWriteOrder(
                organizationUuid,
                projectUuid,
                projectDbtSourceUuid,
                data,
                checks,
                { trx, individualDbtSourceCompile },
            ),
        );
    }

    private async resolveUpdatedWarehouseLocation(
        projectUuid: string,
        projectDbtSourceUuid: string,
        warehouseLocation: WarehouseLocation | undefined,
    ): Promise<WarehouseLocation | undefined> {
        const boundSource = warehouseLocation
            ? (
                  await this.projectDbtSourcesModel.getSourcesWithBindings(
                      projectUuid,
                  )
              ).find(
                  (source) =>
                      source.projectDbtSourceUuid === projectDbtSourceUuid,
              )
            : null;
        return this.resolveWarehouseLocation(
            projectUuid,
            warehouseLocation,
            boundSource?.warehouseConnectionUuid ?? null,
        );
    }

    private async updateSourceInWriteOrder(
        organizationUuid: string,
        projectUuid: string,
        projectDbtSourceUuid: string,
        data: ApiUpdateProjectDbtSource,
        checks: SourceUpdateChecks,
        writeContext: SourceWriteContext,
    ): Promise<ProjectDbtSourceSummary> {
        const { trx } = writeContext;
        const identity = await this.projectModel.getDbtSourceIdentity(
            projectUuid,
            trx,
        );
        const hasNoProjectDbtSource = await this.hasNoProjectDbtSource(
            projectUuid,
            writeContext,
        );
        if (
            !hasNoProjectDbtSource &&
            projectDbtSourceUuid === identity.dbtSourceUuid
        ) {
            if (
                data.name === undefined ||
                data.dbtConnection !== undefined ||
                data.warehouseLocation !== undefined
            ) {
                throw new ParameterError(
                    'Only the primary dbt source name can be updated here',
                );
            }
            assertProjectDbtSourceName(data.name);
            const { project } = checks;
            const additionalSources =
                await this.projectDbtSourcesModel.getSources(projectUuid, trx);
            if (additionalSources.some((source) => source.name === data.name)) {
                throw new AlreadyExistsError(
                    `A dbt source named "${data.name}" already exists on this project`,
                );
            }
            await this.projectModel.updateDbtSourceName(
                projectUuid,
                data.name,
                trx,
            );
            return {
                projectDbtSourceUuid: identity.dbtSourceUuid,
                name: data.name,
                isPrimary: true,
                precedence: 0,
                type: project.dbtConnection.type,
                warehouseLocation: project.warehouseConnection
                    ? getWarehouseLocation(project.warehouseConnection)
                    : EMPTY_WAREHOUSE_LOCATION,
                hasCredentialError: false,
                ...ProjectDbtSourcesService.gitIdentity(project.dbtConnection),
            };
        }
        const existing = await this.projectDbtSourcesModel.getSource(
            projectDbtSourceUuid,
            trx,
        );
        if (existing.projectUuid !== projectUuid) {
            throw new ForbiddenError(
                'This dbt source does not belong to the project',
            );
        }
        if (data.name !== undefined) {
            assertProjectDbtSourceName(data.name);
            if (
                !hasNoProjectDbtSource &&
                data.name === identity.dbtSourceName
            ) {
                throw new AlreadyExistsError(
                    `A dbt source named "${identity.dbtSourceName}" already exists on this project`,
                );
            }
            if (hasNoProjectDbtSource && data.name !== existing.name)
                await this.assertNotRemovedFirstSourceName(
                    projectUuid,
                    data.name,
                    identity.dbtSourceName,
                    writeContext,
                );
        }
        if (checks.sourceType) settledValue(checks.sourceType);
        const isManifestSourceUnderIndividualCompile =
            data.dbtConnection?.type === DbtProjectType.MANIFEST &&
            writeContext.individualDbtSourceCompile;
        if (
            data.dbtConnection &&
            isManifestSourceUnderIndividualCompile &&
            'manifest' in data.dbtConnection &&
            data.dbtConnection.manifest !== undefined
        )
            ProjectDbtSourcesService.assertValidManifest(data.dbtConnection);
        if (data.dbtConnection) {
            ProjectDbtSourcesService.assertLightdashYamlSupported(
                data.dbtConnection,
            );
            ProjectDbtSourcesService.validateGithubPersonalAccessToken(
                data.dbtConnection,
            );
            ProjectDbtSourcesService.validateDbtEnvironmentVariables(
                data.dbtConnection,
            );
        }
        const warehouseLocation = settledValue(checks.warehouseLocation);
        // The edit form receives the connection with secrets stripped; restore
        // any the user did not re-enter from the stored connection.
        const mergedSecretsConnection =
            data.dbtConnection && existing.dbtConnection
                ? ProjectDbtSourcesService.mergeStoredSourceSecrets(
                      data.dbtConnection,
                      existing.dbtConnection,
                  )
                : data.dbtConnection;
        const mergedDbtConnection =
            mergedSecretsConnection &&
            existing.dbtConnection &&
            isManifestSourceUnderIndividualCompile
                ? ProjectDbtSourcesService.keepStoredManifest(
                      mergedSecretsConnection,
                      existing.dbtConnection,
                  )
                : mergedSecretsConnection;
        const dbtConnection = mergedDbtConnection
            ? await this.resolveGithubInstallationForSave(
                  ProjectDbtSourcesService.requireSourceCredentials(
                      mergedDbtConnection,
                  ),
                  organizationUuid,
                  trx,
              )
            : undefined;
        const updated = await this.projectDbtSourcesModel.updateSource(
            projectDbtSourceUuid,
            {
                name: data.name,
                dbtConnection,
                warehouseLocation,
            },
            trx,
        );
        return ProjectDbtSourcesService.toSummary(updated);
    }

    async deleteProjectDbtSource(
        account: Account,
        projectUuid: string,
        projectDbtSourceUuid: string,
    ): Promise<void> {
        const organizationUuid = await this.checkProjectAccess(
            account,
            projectUuid,
            'manage',
        );
        if (
            await this.isIndividualDbtSourceCompileEnabled(
                account,
                organizationUuid,
            )
        ) {
            if (!this.getSchedulerClient) {
                throw new UnexpectedServerError(
                    'Source removal requires the project job scheduler',
                );
            }
            const project = await this.projectModel.get(projectUuid);
            await this.projectModel.runInDbtSourceWriteLock(
                projectUuid,
                (trx) =>
                    this.removeDbtSource(
                        account,
                        organizationUuid,
                        project,
                        projectDbtSourceUuid,
                        trx,
                    ),
            );
            const schedulerClient = this.getSchedulerClient();
            const job = {
                projectUuid,
                organizationUuid,
                userUuid: account.user.id,
            };
            await Promise.all([
                schedulerClient.generateValidation({
                    ...job,
                    context: 'lightdash_app',
                }),
                schedulerClient.indexCatalog({
                    ...job,
                    refreshMetadataBeforeIndex: true,
                    prevCatalogItemsWithTags: [],
                    prevCatalogItemsWithIcons: [],
                    prevMetricTreeEdges: [],
                    prevMetricsTreeNodes: [],
                }),
            ]);
            return;
        }
        await this.projectModel.runInDbtSourceWriteLock(projectUuid, (trx) =>
            this.deleteSourceInWriteOrder(
                account,
                organizationUuid,
                projectUuid,
                projectDbtSourceUuid,
                trx,
            ),
        );
    }

    private async deleteSourceInWriteOrder(
        account: Account,
        organizationUuid: string,
        projectUuid: string,
        projectDbtSourceUuid: string,
        trx: Knex,
    ): Promise<void> {
        const source = await this.projectDbtSourcesModel.getSource(
            projectDbtSourceUuid,
            trx,
        );
        if (source.projectUuid !== projectUuid) {
            throw new ForbiddenError(
                'This dbt source does not belong to the project',
            );
        }
        const sources = await this.projectDbtSourcesModel.getSources(
            projectUuid,
            trx,
        );
        await this.projectDbtSourcesModel.deleteSource(
            projectDbtSourceUuid,
            trx,
        );
        this.analytics.track({
            event: 'dbt_source_removed',
            userId: account.user?.id,
            properties: {
                organizationId: organizationUuid,
                projectId: projectUuid,
                dbtSourceCount: sources.length,
                dbtSourceId: projectDbtSourceUuid,
                isFirstSource: false,
            },
        });
    }

    private async removeDbtSource(
        account: Account,
        organizationUuid: string,
        project: Project,
        projectDbtSourceUuid: string,
        trx: Knex,
    ): Promise<void> {
        const { projectUuid } = project;
        const dbtConnectionType = await this.projectModel.getDbtConnectionType(
            projectUuid,
            trx,
        );
        const identity = await this.projectModel.getDbtSourceIdentity(
            projectUuid,
            trx,
        );
        const sources = await this.projectDbtSourcesModel.getSources(
            projectUuid,
            trx,
        );
        const hasProjectDbtSource = dbtConnectionType !== DbtProjectType.NONE;
        const isProjectDbtSource =
            hasProjectDbtSource &&
            projectDbtSourceUuid === identity.dbtSourceUuid;
        if (isProjectDbtSource) {
            if (project.upstreamProjectUuid) {
                throw new ParameterError(
                    'The first dbt source of a preview project cannot be removed',
                );
            }
        } else {
            const source = await this.projectDbtSourcesModel.getSource(
                projectDbtSourceUuid,
                trx,
            );
            if (source.projectUuid !== projectUuid) {
                throw new ForbiddenError(
                    'This dbt source does not belong to the project',
                );
            }
        }
        await this.projectModel.removeDbtSourceAndItsExplores(
            projectUuid,
            projectDbtSourceUuid,
            isProjectDbtSource ? 'project' : 'additional',
            trx,
        );
        this.analytics.track({
            event: 'dbt_source_removed',
            userId: account.user?.id,
            properties: {
                organizationId: organizationUuid,
                projectId: projectUuid,
                dbtSourceCount:
                    sources.length + (hasProjectDbtSource ? 1 : 0) - 1,
                dbtSourceId: projectDbtSourceUuid,
                isFirstSource: isProjectDbtSource,
            },
        });
    }
}
