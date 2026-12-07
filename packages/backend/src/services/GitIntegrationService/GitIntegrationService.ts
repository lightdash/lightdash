/* eslint-disable no-await-in-loop */
import { subject } from '@casl/ability';
import {
    AdditionalMetric,
    AlreadyExistsError,
    ApiCustomDimensionWriteBackPreview,
    ApiGithubDbtWritePreview,
    CustomDimension,
    DbtGithubProjectConfig,
    DbtGitlabProjectConfig,
    DbtProjectConfig,
    DbtProjectType,
    DbtSchemaEditor,
    DbtVersionOptionLatest,
    Explore,
    FeatureFlags,
    ForbiddenError,
    friendlyName,
    getCustomDimensionWriteBackError,
    getErrorMessage,
    getLatestSupportDbtVersion,
    GitBranch,
    GitFileOrDirectory,
    GitIntegrationConfiguration,
    hasSourceSpecificWritebackContext,
    isCustomBinDimension,
    isExploreError,
    isGitProjectType,
    isUserWithOrg,
    LightdashModelEditor,
    NotFoundError,
    ParameterError,
    ParseError,
    Project,
    ProjectSummary,
    ProjectType,
    PullRequestCreated,
    PullRequestProvider,
    PullRequestSource,
    QueryExecutionContext,
    RegisteredAccount,
    resolveCustomDimensionWriteback,
    resolveCustomMetricWritebackColumn,
    SavedChart,
    SessionUser,
    snakeCaseName,
    SupportedDbtVersions,
    UnexpectedServerError,
    UUID,
    VizColumn,
    WarehouseSqlBuilder,
    Writeback,
} from '@lightdash/common';
import { warehouseSqlBuilderFromType } from '@lightdash/warehouses';
import * as yaml from 'js-yaml';
import { nanoid } from 'nanoid';
import { z } from 'zod';
import {
    LightdashAnalytics,
    WriteBackEvent,
} from '../../analytics/LightdashAnalytics';
import { toSessionUser } from '../../auth/account';
import * as BitbucketClient from '../../clients/bitbucket/Bitbucket';
import * as GithubClient from '../../clients/github/Github';
import * as GitlabClient from '../../clients/gitlab/Gitlab';
import { LightdashConfig } from '../../config/parseConfig';
import Logger from '../../logging/logger';
import { type FeatureFlagModel } from '../../models/FeatureFlagModel/FeatureFlagModel';
import { GithubAppInstallationsModel } from '../../models/GithubAppInstallations/GithubAppInstallationsModel';
import { ProjectDbtSourcesModel } from '../../models/ProjectDbtSourcesModel';
import { ProjectModel } from '../../models/ProjectModel/ProjectModel';
import { PullRequestsModel } from '../../models/PullRequestsModel';
import { SavedChartModel } from '../../models/SavedChartModel';
import { SpaceModel } from '../../models/SpaceModel';
import { BaseService } from '../BaseService';
import type { GithubAppService } from '../GithubAppService/GithubAppService';
import { loadModelSourceCompileState } from '../modelSourceCompile';

type GitIntegrationServiceArguments = {
    lightdashConfig: LightdashConfig;
    savedChartModel: SavedChartModel;
    projectModel: ProjectModel;
    projectDbtSourcesModel: ProjectDbtSourcesModel;
    spaceModel: SpaceModel;
    githubAppInstallationsModel: GithubAppInstallationsModel;
    githubAppService: GithubAppService;
    pullRequestsModel: PullRequestsModel;
    analytics: LightdashAnalytics;
    featureFlagModel: Pick<FeatureFlagModel, 'get'>;
};

type ExploreWritebackSource = {
    name: string;
    dbtConnection: DbtProjectConfig;
};

type TableSourceOwner = {
    table: string;
    sourceUuid: string | undefined;
    sourceName: string | undefined;
};

type GitRepository = {
    owner: string;
    repo: string;
    branch: string;
    path: string;
    hostDomain?: string;
    semanticLayer?: 'dbt' | 'lightdash';
    type: DbtProjectType.GITHUB | DbtProjectType.GITLAB;
};

type GitProps = {
    owner: string;
    repo: string;
    branch: string;
    path: string;
    token: string; // Either a bot token from InstallationId or a personal access token from the project
    installationId?: string; // For github requests using the installation id as a bot
    mainBranch: string;
    quoteChar: `"` | `'`;
    hostDomain?: string; // For GitLab or GitHub Enterprise
    type: DbtProjectType.GITHUB | DbtProjectType.GITLAB;
    dbtVersion?: SupportedDbtVersions;
    semanticLayer?: 'dbt' | 'lightdash';
};

type DbtWritebackGitProps =
    | GitProps
    | (Omit<GitProps, 'type'> & { type: DbtProjectType.BITBUCKET });

type WritebackFields =
    | {
          fieldType: 'customDimensions';
          fields: CustomDimension[];
      }
    | {
          fieldType: 'customMetrics';
          fields: AdditionalMetric[];
      };

type WritebackTarget =
    | { kind: 'legacy'; table: string }
    | {
          kind: 'compiled';
          table: string;
          exploreName: string;
          ymlPath: string | undefined;
      };

type ResolvedWriteback<T> = Writeback<T> & { target: WritebackTarget };

type ResolvedWritebacks =
    | {
          fieldType: 'customDimensions';
          items: ResolvedWriteback<CustomDimension>[];
      }
    | {
          fieldType: 'customMetrics';
          items: ResolvedWriteback<AdditionalMetric>[];
      };

type WriteBackGitArgs = DbtWritebackGitProps & { projectUuid: UUID };

type WriteBackFileArgs = WriteBackGitArgs & WritebackFields;

type CreatePullRequestArgs =
    | {
          type: 'customDimensions';
          fields: CustomDimension[];
          exploreName?: string;
      }
    | { type: 'customMetrics'; fields: AdditionalMetric[] };

type YamlEditor = DbtSchemaEditor | LightdashModelEditor;

type OpenYamlFile = { fileName: string; sha: string; editor: YamlEditor };

// Keep backward compatibility
type GithubProps = GitProps;

const yamlQuoteCharSchema = z.enum(['"', "'"]);

export class GitIntegrationService extends BaseService {
    private readonly lightdashConfig: LightdashConfig;

    private readonly savedChartModel: SavedChartModel;

    private readonly projectModel: ProjectModel;

    private readonly projectDbtSourcesModel: ProjectDbtSourcesModel;

    private readonly spaceModel: SpaceModel;

    private readonly githubAppInstallationsModel: GithubAppInstallationsModel;

    private readonly githubAppService: GithubAppService;

    private readonly pullRequestsModel: PullRequestsModel;

    private readonly analytics: LightdashAnalytics;

    private readonly featureFlagModel: Pick<FeatureFlagModel, 'get'>;

    constructor(args: GitIntegrationServiceArguments) {
        super();
        this.lightdashConfig = args.lightdashConfig;
        this.savedChartModel = args.savedChartModel;
        this.projectModel = args.projectModel;
        this.projectDbtSourcesModel = args.projectDbtSourcesModel;
        this.spaceModel = args.spaceModel;
        this.githubAppInstallationsModel = args.githubAppInstallationsModel;
        this.githubAppService = args.githubAppService;
        this.pullRequestsModel = args.pullRequestsModel;
        this.analytics = args.analytics;
        this.featureFlagModel = args.featureFlagModel;
    }

    /**
     * Record a write-back pull request in the `pull_requests` table so it shows
     * up in project settings. Best-effort: the PR already exists on the
     * provider, so a failure to persist the record must never surface to the
     * caller or undo the write-back.
     */
    async recordPullRequest({
        user,
        projectUuid,
        type,
        owner,
        repo,
        prNumber,
        prUrl,
        source,
    }: {
        user: SessionUser;
        projectUuid: string;
        type: DbtProjectType;
        owner: string;
        repo: string;
        prNumber: number;
        prUrl: string;
        source: PullRequestSource;
    }): Promise<void> {
        const legacyProvider =
            type === DbtProjectType.GITHUB
                ? PullRequestProvider.GITHUB
                : PullRequestProvider.GITLAB;
        try {
            await this.pullRequestsModel.create({
                organizationUuid: user.organizationUuid!,
                projectUuid,
                createdByUserUuid: user.userUuid,
                provider:
                    type === DbtProjectType.BITBUCKET
                        ? PullRequestProvider.BITBUCKET
                        : legacyProvider,
                source,
                owner,
                repo,
                prNumber,
                prUrl,
            });
        } catch (error) {
            this.logger.warn('Failed to record pull request', {
                projectUuid,
                prUrl,
                error: getErrorMessage(error),
            });
        }
    }

    async getInstallationId(user: SessionUser) {
        const installationId =
            await this.githubAppInstallationsModel.getInstallationId(
                user.organizationUuid!,
            );
        if (!installationId) {
            throw new Error('Invalid Github installation id');
        }
        return installationId;
    }

    async getConfiguration(
        user: SessionUser,
    ): Promise<GitIntegrationConfiguration> {
        if (!isUserWithOrg(user)) {
            throw new UnexpectedServerError(
                'User is not part of an organization.',
            );
        }
        const installationId =
            await this.githubAppInstallationsModel.getInstallationId(
                user.organizationUuid,
            );
        return {
            enabled: !!installationId,
            installationId,
        };
    }

    static async createBranch(gitProps: DbtWritebackGitProps) {
        await GitIntegrationService.createBranchFrom(
            gitProps,
            await GitIntegrationService.getBaseCommitSha(gitProps),
        );
    }

    private static async getBaseCommitSha({
        owner,
        repo,
        mainBranch,
        token,
        type,
        hostDomain,
        installationId,
    }: DbtWritebackGitProps): Promise<string> {
        try {
            if (type === DbtProjectType.BITBUCKET) {
                const baseBranch = await BitbucketClient.getBranch({
                    owner,
                    repo,
                    token,
                    branch: mainBranch,
                });
                return baseBranch.target.hash;
            }
            const getLastCommit =
                type === DbtProjectType.GITHUB
                    ? GithubClient.getLastCommit
                    : GitlabClient.getLastCommit;
            const { sha } = await getLastCommit({
                owner,
                repo,
                branch: mainBranch,
                installationId,
                token,
                hostDomain,
            });
            return sha;
        } catch (error) {
            // `mainBranch` is the branch from the project's dbt connection
            // settings. Both Git clients report a missing (or invisible)
            // branch as NotFoundError; say where it comes from so the user can
            // fix it instead of seeing a generic server error.
            if (error instanceof NotFoundError) {
                throw new NotFoundError(
                    `Branch "${mainBranch}" not found in ${owner}/${repo}. It may have been deleted or renamed, or the Git integration may not have access to this repository. Check the branch configured in the project's dbt connection settings.`,
                );
            }
            throw error;
        }
    }

    private static async createBranchFrom(
        {
            owner,
            repo,
            mainBranch,
            token,
            branch,
            type,
            hostDomain,
            installationId,
        }: DbtWritebackGitProps,
        commitSha: string,
    ) {
        Logger.debug(
            `Creating branch ${branch} from ${mainBranch} (commit: ${commitSha}) in ${owner}/${repo}`,
        );

        if (type === DbtProjectType.BITBUCKET) {
            await BitbucketClient.createBranch({
                owner,
                repo,
                token,
                branch,
                sha: commitSha,
            });
        } else {
            const createBranch =
                type === DbtProjectType.GITHUB
                    ? GithubClient.createBranch
                    : GitlabClient.createBranch;
            await createBranch({
                branch,
                owner,
                repo,
                sha: commitSha,
                installationId,
                token,
                hostDomain,
            });
        }

        Logger.debug(
            `Successfully created branch ${branch} in ${owner}/${repo}`,
        );
    }

    async getPullRequestDetails({
        user,
        customMetrics,
        owner,
        repo,
        mainBranch,
        branchName,
        chart,
        projectUuid,
    }: {
        user: SessionUser;
        customMetrics: AdditionalMetric[];
        owner: string;
        repo: string;
        mainBranch: string;
        branchName: string;
        chart?: SavedChart;
        projectUuid: string;
    }): Promise<PullRequestCreated> {
        const prTitle = chart
            ? `Added ${customMetrics.length} custom metrics from chart ${chart.name}`
            : `Added ${customMetrics.length} custom metrics`;

        // TODO should we use the api to get the link to the PR ?
        const prBody = `Created by Lightdash, this PR adds ${customMetrics.length} custom metrics to the dbt model
            
Triggered by user ${user.firstName} ${user.lastName} (${user.email})
`;

        const chartDetails = chart
            ? `
Affected charts: 
- [${chart.name}](${
                  new URL(
                      `/projects/${projectUuid}/charts/${chart.uuid}`,
                      this.lightdashConfig.siteUrl,
                  ).href
              })
        `
            : ``;

        const prUrl = `https://github.com/${owner}/${repo}/compare/${mainBranch}...${owner}:${repo}:${branchName}?expand=1&title=${prTitle}&body=${encodeURIComponent(
            prBody + chartDetails,
        )}`;
        return {
            prTitle,
            prUrl,
        };
    }

    private static isNativeConnection(
        dbtConnection: DbtProjectConfig,
    ): boolean {
        return (
            dbtConnection.type === DbtProjectType.GITHUB &&
            dbtConnection.semanticLayer === 'lightdash'
        );
    }

    private async getModelFileName(
        project: Project,
        isNative: boolean,
        target: WritebackTarget,
        path: string,
    ): Promise<string> {
        let ymlPath;
        if (target.kind === 'compiled') {
            ymlPath = target.ymlPath;
        } else if (isNative) {
            ymlPath = await this.getNativeModelPath(
                project.projectUuid,
                target.table,
            );
        } else {
            ({ ymlPath } = await this.projectModel.getExploreFromCache(
                project.projectUuid,
                target.table,
            ));
        }
        if (!ymlPath) {
            throw new ParameterError(
                'Your project needs to be compiled before writing back custom fields. Please refresh your project to fix this issue.',
            );
        }
        return GitIntegrationService.removeExtraSlashes(`${path}/${ymlPath}`);
    }

    private static readGitFile(
        {
            owner,
            repo,
            branch,
            installationId,
            token,
            hostDomain,
            type,
        }: WriteBackGitArgs,
        fileName: string,
    ) {
        const getFileContent = {
            [DbtProjectType.GITHUB]: GithubClient.getFileContent,
            [DbtProjectType.GITLAB]: GitlabClient.getFileContent,
            [DbtProjectType.BITBUCKET]: BitbucketClient.getFileContent,
        }[type];
        return getFileContent({
            fileName,
            owner,
            repo,
            branch,
            installationId,
            token,
            hostDomain,
        });
    }

    private static createEditor(
        project: Project,
        isNative: boolean,
        content: string,
        fileName: string,
    ): YamlEditor {
        if (isNative) {
            return new LightdashModelEditor(content, fileName);
        }
        const dbtVersion =
            project.dbtVersion === DbtVersionOptionLatest.LATEST
                ? getLatestSupportDbtVersion()
                : project.dbtVersion;
        const editor = new DbtSchemaEditor(content, fileName, dbtVersion);
        if (!editor.hasModels()) {
            throw new ParseError(`No models found in ${fileName}`);
        }
        return editor;
    }

    // Models sharing a YAML file get the same editor, so the file is read and
    // written once.
    private async openYamlFiles(
        args: WriteBackGitArgs,
        targets: Map<string, WritebackTarget>,
        source?: ExploreWritebackSource,
    ): Promise<Map<string, OpenYamlFile>> {
        const project = await this.projectModel.get(args.projectUuid);
        const isNative = source
            ? args.semanticLayer === 'lightdash'
            : GitIntegrationService.isNativeConnection(project.dbtConnection);
        const byFileName = new Map<string, OpenYamlFile>();
        const byTable = new Map<string, OpenYamlFile>();
        for (const [table, target] of targets) {
            const fileName = await this.getModelFileName(
                project,
                isNative,
                target,
                args.path,
            );
            const open = byFileName.get(fileName);
            if (open) {
                byTable.set(table, open);
            } else {
                const { content, sha } =
                    await GitIntegrationService.readGitFile(args, fileName);
                const file = {
                    fileName,
                    sha,
                    editor: GitIntegrationService.createEditor(
                        project,
                        isNative,
                        content,
                        fileName,
                    ),
                };
                byFileName.set(fileName, file);
                byTable.set(table, file);
            }
        }
        return byTable;
    }

    private async getWarehouseSqlBuilder(
        projectUuid: UUID,
        tableName: string,
        resolvedExploreName?: string,
    ): Promise<WarehouseSqlBuilder> {
        const exploreName =
            resolvedExploreName ??
            (await this.getExploreContainingTable(projectUuid, tableName)).name;
        const credentials =
            await this.projectModel.getWarehouseConnectionForBinding(
                projectUuid,
                { kind: 'explore', exploreName },
            );
        return warehouseSqlBuilderFromType(
            credentials.type,
            credentials.startOfWeek,
        );
    }

    private async getWritebackSqlBuilders(
        projectUuid: UUID,
        targets: Map<string, WritebackTarget>,
    ): Promise<Map<string, WarehouseSqlBuilder>> {
        return new Map(
            await Promise.all(
                [...targets].map(
                    async ([table, target]) =>
                        [
                            table,
                            await this.getWarehouseSqlBuilder(
                                projectUuid,
                                table,
                                target.kind === 'compiled'
                                    ? target.exploreName
                                    : undefined,
                            ),
                        ] as const,
                ),
            ),
        );
    }

    private static getWritebackTargets(items: ResolvedWriteback<unknown>[]) {
        return new Map(items.map(({ target }) => [target.table, target]));
    }

    private async createWritebackApplier(
        projectUuid: UUID,
        writebacks: ResolvedWritebacks,
        targets: Map<string, WritebackTarget>,
    ): Promise<(editor: YamlEditor, table: string) => YamlEditor> {
        const ofTable =
            (table: string) =>
            ({ target }: ResolvedWriteback<unknown>) =>
                target.table === table;
        if (writebacks.fieldType === 'customMetrics') {
            return (editor, table) =>
                editor.addCustomMetrics(
                    writebacks.items.filter(ofTable(table)),
                );
        }
        const builders = await this.getWritebackSqlBuilders(
            projectUuid,
            targets,
        );
        return (editor, table) => {
            const builder = builders.get(table);
            if (!builder)
                throw new ParameterError(
                    `No warehouse connection found for model "${table}".`,
                );
            return editor.addCustomDimensions(
                writebacks.items.filter(ofTable(table)),
                builder,
            );
        };
    }

    private async prepareFileUpdates(
        args: WriteBackGitArgs,
        writebacks: ResolvedWritebacks,
        source?: ExploreWritebackSource,
    ) {
        const targets = GitIntegrationService.getWritebackTargets(
            writebacks.items,
        );
        const files = await this.openYamlFiles(args, targets, source);
        const apply = await this.createWritebackApplier(
            args.projectUuid,
            writebacks,
            targets,
        );
        files.forEach((file, table) => apply(file.editor, table));
        const fieldsType =
            writebacks.fieldType === 'customDimensions'
                ? 'custom dimension'
                : 'custom metric';
        return [...new Set(files.values())].map((file) => {
            const fileItems = writebacks.items.filter(
                (item) => files.get(item.target.table) === file,
            );
            const fileModels = [
                ...new Set(fileItems.map((item) => item.column.model)),
            ];
            return {
                type: args.type,
                owner: args.owner,
                repo: args.repo,
                fileName: file.fileName,
                content: file.editor.toString({ quoteChar: args.quoteChar }),
                fileSha: file.sha,
                branch: args.branch,
                installationId: args.installationId,
                token: args.token,
                hostDomain: args.hostDomain,
                message: `Updated file ${file.fileName} with ${fileItems.length} custom ${fieldsType}s from ${fileModels.join(', ')}`,
            };
        });
    }

    private async getExploreContainingTable(
        projectUuid: UUID,
        table: string,
    ): Promise<Explore> {
        const explore = await this.projectModel.findExploreContainingTable(
            projectUuid,
            table,
        );
        if (explore === undefined || isExploreError(explore)) {
            throw new ParameterError(
                'Your project needs to be compiled before writing back custom fields. Please refresh your project to fix this issue.',
            );
        }
        return explore;
    }

    private createExploreLoader(
        projectUuid: UUID,
    ): (table: string) => Promise<Explore> {
        const explores = new Map<string, Promise<Explore>>();
        return (table: string) => {
            const cached = explores.get(table);
            if (cached) return cached;
            const explore = this.getExploreContainingTable(projectUuid, table);
            explores.set(table, explore);
            return explore;
        };
    }

    private createWritebackResolver(
        projectUuid: UUID,
        getExplore: (
            table: string,
        ) => Promise<Explore> = this.createExploreLoader(projectUuid),
        useCompiledTargets = false,
    ) {
        return <T extends { table: string }>(
            fields: T[],
            resolveField: (
                explore: Explore,
                field: T,
            ) => Writeback<T> | Promise<Writeback<T>>,
        ): Promise<ResolvedWriteback<T>[]> =>
            Promise.all(
                fields.map(async (field) => {
                    const explore = await getExplore(field.table);
                    const writeback = await resolveField(explore, field);
                    if (!useCompiledTargets) {
                        return {
                            ...writeback,
                            target: {
                                kind: 'legacy',
                                table: writeback.column.model,
                            },
                        };
                    }
                    const rootTable = GitIntegrationService.getRootTableName(
                        explore,
                        field.table,
                    );
                    return {
                        ...writeback,
                        target: {
                            kind: 'compiled',
                            table: field.table,
                            exploreName: explore.name,
                            ymlPath:
                                explore.tables[rootTable].ymlPath ??
                                (rootTable === explore.baseTable
                                    ? explore.ymlPath
                                    : undefined),
                        },
                    };
                }),
            );
    }

    private resolveDimensionWritebacks(
        projectUuid: UUID,
        fields: CustomDimension[],
        getExplore: ((table: string) => Promise<Explore>) | undefined,
        useCompiledTargets: boolean,
        validateCrossSourceReferences = false,
    ) {
        const findModelExplore = useCompiledTargets
            ? async (name: string) => {
                  try {
                      const explore =
                          await this.projectModel.getExploreFromCache(
                              projectUuid,
                              name,
                          );
                      return isExploreError(explore) ? undefined : explore;
                  } catch (error) {
                      if (error instanceof NotFoundError) return undefined;
                      throw error;
                  }
              }
            : undefined;
        return this.createWritebackResolver(
            projectUuid,
            getExplore,
            useCompiledTargets,
        )(fields, (explore, field) =>
            resolveCustomDimensionWriteback(
                explore,
                field,
                findModelExplore,
                validateCrossSourceReferences,
            ),
        );
    }

    private async resolveWritebacks(
        projectUuid: UUID,
        fields: WritebackFields,
        getExplore?: (table: string) => Promise<Explore>,
        useCompiledTargets = false,
        validateCrossSourceReferences = false,
    ): Promise<ResolvedWritebacks> {
        if (fields.fields.length === 0) {
            throw new ParameterError(
                `No custom ${fields.fieldType === 'customDimensions' ? 'dimension' : 'metric'}s found`,
            );
        }
        return fields.fieldType === 'customDimensions'
            ? {
                  fieldType: 'customDimensions',
                  items: await this.resolveDimensionWritebacks(
                      projectUuid,
                      fields.fields,
                      getExplore,
                      useCompiledTargets,
                      validateCrossSourceReferences,
                  ),
              }
            : {
                  fieldType: 'customMetrics',
                  items: await this.createWritebackResolver(
                      projectUuid,
                      getExplore,
                      useCompiledTargets,
                  )(fields.fields, (explore, field) => ({
                      field,
                      column: resolveCustomMetricWritebackColumn(
                          explore,
                          field,
                      ),
                  })),
              };
    }

    private static getFieldTables(
        fields: ReadonlyArray<{ table: string }>,
    ): string[] {
        return fields.map((field) => field.table);
    }

    private static toWritebackFields(
        args: CreatePullRequestArgs,
    ): WritebackFields {
        return args.type === 'customDimensions'
            ? { fieldType: 'customDimensions', fields: args.fields }
            : { fieldType: 'customMetrics', fields: args.fields };
    }

    private static async updatePreparedFiles(
        updates: Awaited<
            ReturnType<GitIntegrationService['prepareFileUpdates']>
        >,
        branch: string,
    ): Promise<void> {
        for (const { type, ...update } of updates) {
            if (type === DbtProjectType.BITBUCKET) {
                await BitbucketClient.commitFiles({
                    owner: update.owner,
                    repo: update.repo,
                    token: update.token,
                    branch,
                    expectedParent: update.fileSha,
                    message: update.message,
                    changes: [
                        {
                            path: update.fileName,
                            content: update.content,
                            action: 'upsert',
                        },
                    ],
                });
            } else {
                const updateFile =
                    type === DbtProjectType.GITHUB
                        ? GithubClient.updateFile
                        : GitlabClient.updateFile;
                await updateFile({ ...update, branch });
            }
            Logger.debug('Successfully updated file', {
                type,
                owner: update.owner,
                repo: update.repo,
                fileName: update.fileName,
                branch,
            });
        }
    }

    async updateFile(args: WriteBackFileArgs): Promise<void> {
        const writebacks = await this.resolveWritebacks(args.projectUuid, args);
        await GitIntegrationService.updatePreparedFiles(
            await this.prepareFileUpdates(args, writebacks),
            args.branch,
        );
    }

    private async getNativeModelPath(
        projectUuid: string,
        table: string,
    ): Promise<string> {
        const explores =
            await this.projectModel.getAllExploresFromCache(projectUuid);
        const paths = new Set(
            Object.values(explores).flatMap((explore) => {
                if (isExploreError(explore)) return [];
                const sourcePath = explore.tables[table]?.ymlPath;
                return sourcePath ? [sourcePath] : [];
            }),
        );
        if (paths.size !== 1) {
            throw new ParameterError(
                `Cannot determine the native source file for ${table}. Refresh the project before writing back.`,
            );
        }
        return [...paths][0];
    }

    private static getGitRepository(
        connection: DbtProjectConfig,
        connectionOwnerLabel: string,
    ): GitRepository {
        if (
            connection.type !== DbtProjectType.GITHUB &&
            connection.type !== DbtProjectType.GITLAB
        )
            throw new ParameterError(
                `invalid dbt connection type ${connection.type} for ${connectionOwnerLabel}`,
            );
        const [owner, repo] = connection.repository.split('/');
        return {
            owner,
            repo,
            branch: connection.branch,
            path: connection.project_sub_path,
            hostDomain: connection.host_domain,
            semanticLayer:
                connection.type === DbtProjectType.GITHUB
                    ? connection.semanticLayer
                    : undefined,
            type: connection.type,
        };
    }

    async getProjectRepo(
        projectUuid: string,
        user?: Pick<SessionUser, 'userUuid'>,
    ) {
        const project = await this.projectModel.get(projectUuid);
        if (
            user &&
            (await loadModelSourceCompileState(
                {
                    featureFlagModel: this.featureFlagModel,
                    projectDbtSourcesModel: this.projectDbtSourcesModel,
                },
                {
                    projectUuid,
                    dbtConnectionType: project.dbtConnection.type,
                    userUuid: user.userUuid,
                    organizationUuid: project.organizationUuid,
                },
            )) === 'model_sources'
        ) {
            throw new ParameterError(
                "This project has no git repository of its own. Its models are in its model sources, and this feature can use only a project's own repository for now.",
            );
        }
        return {
            organizationUuid: project.organizationUuid,
            ...GitIntegrationService.getGitRepository(
                project.dbtConnection,
                `project ${project.name}`,
            ),
        };
    }

    private static getRootTableName(
        explore: Explore,
        tableName: string,
    ): string {
        const visited = new Set<string>();
        let rootName = tableName;
        let parentName = explore.tables[rootName]?.nestedFrom?.parentTable;
        while (parentName !== undefined && !visited.has(parentName)) {
            visited.add(rootName);
            rootName = parentName;
            parentName = explore.tables[rootName]?.nestedFrom?.parentTable;
        }
        return rootName;
    }

    private static getTableSourceOwner(
        explore: Explore,
        tableName: string,
    ): TableSourceOwner {
        const rootName = GitIntegrationService.getRootTableName(
            explore,
            tableName,
        );
        const rootTable = explore.tables[rootName];
        const modelIdentity =
            rootName === explore.baseTable
                ? explore.dbtModelIdentity
                : undefined;
        return {
            table: rootName,
            sourceUuid:
                rootTable?.dbtSourceUuid ??
                modelIdentity?.sourceUuid ??
                undefined,
            sourceName:
                rootTable?.dbtSourceName ??
                modelIdentity?.sourceName ??
                undefined,
        };
    }

    private static describeSourceOwner(owner: TableSourceOwner): string {
        return owner.sourceName !== undefined
            ? `source "${owner.sourceName}"`
            : `source of model "${owner.table}"`;
    }

    private async resolveExploreWritebackSource(
        projectUuid: string,
        tables: string[],
        getExplore: (table: string) => Promise<Explore>,
    ): Promise<ExploreWritebackSource | undefined> {
        const owners = await Promise.all(
            [...new Set(tables)].map(async (table) =>
                GitIntegrationService.getTableSourceOwner(
                    await getExplore(table),
                    table,
                ),
            ),
        );
        if (owners.every((owner) => owner.sourceUuid === undefined)) {
            return undefined;
        }
        const { dbtSourceUuid: primarySourceUuid } =
            await this.projectModel.getDbtSourceIdentity(projectUuid);
        const getAdditionalSourceUuid = ({ sourceUuid }: TableSourceOwner) =>
            sourceUuid === primarySourceUuid ? undefined : sourceUuid;
        if (new Set(owners.map(getAdditionalSourceUuid)).size > 1) {
            const sourceNames = [
                ...new Set(
                    owners.map((candidate) =>
                        getAdditionalSourceUuid(candidate) === undefined
                            ? '"Project dbt connection"'
                            : GitIntegrationService.describeSourceOwner(
                                  candidate,
                              ),
                    ),
                ),
            ].join(', ');
            throw new ParameterError(
                `Custom fields from more than one source cannot be written back in one pull request: ${sourceNames}. Write back the fields of each source separately.`,
            );
        }
        const owner = owners.find(
            (candidate) => getAdditionalSourceUuid(candidate) !== undefined,
        );
        if (owner === undefined) {
            return undefined;
        }
        const source = (
            await this.projectDbtSourcesModel.getSources(projectUuid)
        ).find(
            (candidate) => candidate.projectDbtSourceUuid === owner.sourceUuid,
        );
        if (!source) {
            throw new ParameterError(
                `The ${GitIntegrationService.describeSourceOwner(owner)} is no longer connected to this project. Refresh the project before writing back.`,
            );
        }
        if (source.hasCredentialError) {
            throw new ParameterError(
                `Lightdash cannot read the connection of dbt source "${source.name}". Update the connection of this source before writing back.`,
            );
        }
        if (!source.dbtConnection || !isGitProjectType(source.dbtConnection)) {
            throw new ParameterError(
                `Explore write-back needs a GitHub, GitLab or Bitbucket repository. The dbt source "${source.name}" is not connected to one.`,
            );
        }
        return { name: source.name, dbtConnection: source.dbtConnection };
    }

    private async getExploreWritebackSourceContext(
        user: SessionUser,
        organizationUuid: string,
        projectUuid: string,
        tables: string[],
        getExplore: (table: string) => Promise<Explore>,
        exploreName?: string,
    ) {
        const { enabled } = await this.featureFlagModel.get({
            featureFlagId: FeatureFlags.IndividualDbtSourceCompile,
            user: { userUuid: user.userUuid, organizationUuid },
        });
        if (!enabled) {
            await this.assertExploreWritebackSourceIsUnambiguous(projectUuid);
            return undefined;
        }
        const currentExplore =
            exploreName === undefined
                ? undefined
                : await this.projectModel.getExploreFromCache(
                      projectUuid,
                      exploreName,
                  );
        const getCurrentExplore =
            currentExplore &&
            !isExploreError(currentExplore) &&
            hasSourceSpecificWritebackContext(currentExplore)
                ? async () => currentExplore
                : undefined;
        return {
            source: await this.resolveExploreWritebackSource(
                projectUuid,
                tables,
                getCurrentExplore ?? getExplore,
            ),
            getCurrentExplore,
        };
    }

    private async assertExploreWritebackSourceIsUnambiguous(
        projectUuid: string,
    ): Promise<void> {
        const additionalGitBackedSources = (
            await this.projectDbtSourcesModel.getSources(projectUuid)
        ).filter(
            (source) =>
                source.dbtConnection?.type === DbtProjectType.GITHUB ||
                source.dbtConnection?.type === DbtProjectType.GITLAB ||
                source.dbtConnection?.type === DbtProjectType.BITBUCKET,
        );

        if (additionalGitBackedSources.length === 0) {
            return;
        }

        const sourceNames = [
            'Project dbt connection',
            ...additionalGitBackedSources.map((source) => source.name),
        ]
            .map((name) => `"${name}"`)
            .join(', ');

        throw new ParameterError(
            `Explore write-back cannot determine which dbt source owns this model on a project with multiple git-backed dbt sources: ${sourceNames}`,
        );
    }

    private async getProjectInOrganization(
        user: SessionUser,
        projectUuid: string,
    ): Promise<ProjectSummary> {
        const project = await this.projectModel.getSummary(projectUuid);
        if (project.organizationUuid !== user.organizationUuid) {
            throw new ForbiddenError();
        }
        return project;
    }

    /**
     * Get the protected branch for a project.
     * For normal projects: the project's configured branch (e.g., "main")
     * For preview projects: the upstream project's configured branch
     */
    private async getProtectedBranch(project: ProjectSummary): Promise<string> {
        if (
            project.type === ProjectType.PREVIEW &&
            project.upstreamProjectUuid
        ) {
            // Preview project: protected branch is upstream's configured branch
            const upstream = await this.projectModel.get(
                project.upstreamProjectUuid,
            );
            const upstreamConnection = upstream.dbtConnection as
                | DbtGithubProjectConfig
                | DbtGitlabProjectConfig;
            return upstreamConnection.branch;
        }

        // Normal project: protected branch is this project's configured branch
        const { branch } = await this.getProjectRepo(project.projectUuid);
        return branch;
    }

    async getOrUpdateToken(organizationUuid: string) {
        const { token, refreshToken } =
            await this.githubAppInstallationsModel.getAuth(organizationUuid);
        const { token: newToken, refreshToken: newRefreshToken } =
            await GithubClient.getOrRefreshToken(token, refreshToken);
        if (newToken !== token) {
            await this.githubAppInstallationsModel.updateAuth(
                organizationUuid,
                newToken,
                newRefreshToken,
            );
        }
        return newToken;
    }

    /*
    Gets all the information needed to create a branch and a pull request
    - owner: The owner of the repository
    - repo: The repository name
    - branch: A unique generated branch name (eg: lightdash-johndoe-1234)
    - mainBranch: The original branch of the project (eg: main)
    - path: The path to the project (eg: lightdash/dbt)
    - token: The token to use for the Git requests, it can be either an installation token (Github integration) or a personal access token (project settings)
    - installationId: Optional, The installation id of the user
    - quoteChar: The quote character to use when replacing YML content ("" or "'")
    */
    private async getGitProps(
        user: SessionUser,
        projectUuid: string,
        quoteChar: `"` | `'`,
        source?: ExploreWritebackSource,
    ) {
        const { branch, path, semanticLayer } = source
            ? GitIntegrationService.getGitRepository(
                  source.dbtConnection,
                  `dbt source "${source.name}"`,
              )
            : await this.getProjectRepo(projectUuid, user);
        const { owner, repo, hostDomain, type, token, installationId } = source
            ? await this.getSourceGitCredentials(user, projectUuid, source)
            : await this.getGitCredentials(user, projectUuid, {
                  preferUserToken: true,
              });

        const userName = `${snakeCaseName(
            user.firstName[0] || '',
        )}${snakeCaseName(user.lastName)}`;
        const branchName = `lightdash-${userName}-${nanoid(4)}`;

        // Get the dbt version from the project
        const project = await this.projectModel.get(projectUuid);
        const dbtVersion =
            project.dbtVersion === DbtVersionOptionLatest.LATEST
                ? getLatestSupportDbtVersion()
                : project.dbtVersion;

        const gitProps: GitProps = {
            owner,
            repo,
            branch: branchName,
            mainBranch: branch,
            token,
            path,
            hostDomain,
            type,
            installationId,
            quoteChar,
            dbtVersion,
            semanticLayer,
        };
        return gitProps;
    }

    private async getDbtWritebackGitProps(
        user: SessionUser,
        projectUuid: string,
        quoteChar: `"` | `'`,
        source?: ExploreWritebackSource,
    ): Promise<DbtWritebackGitProps> {
        const project = await this.projectModel.get(projectUuid);
        const connection = source?.dbtConnection ?? project.dbtConnection;
        if (
            connection.type === DbtProjectType.GITHUB ||
            connection.type === DbtProjectType.GITLAB
        ) {
            return this.getGitProps(user, projectUuid, quoteChar, source);
        }
        if (connection.type !== DbtProjectType.BITBUCKET) {
            throw new ParameterError(
                `invalid dbt connection type ${connection.type} for ${
                    source
                        ? `dbt source "${source.name}"`
                        : `project ${project.name}`
                }`,
            );
        }
        const { organizationUuid } =
            await this.projectModel.getSummary(projectUuid);
        if (
            user.organizationUuid !== organizationUuid ||
            this.createAuditedAbility(user).cannot(
                'manage',
                subject('SourceCode', {
                    organizationUuid,
                    projectUuid,
                    isProtectedBranch: false,
                }),
            )
        ) {
            throw new ForbiddenError(
                'You need permission to manage source code to write back to Bitbucket',
            );
        }
        const repository =
            BitbucketClient.resolveBitbucketRepository(connection);
        const credentials = source
            ? await this.getSourceBitbucketCredentials(
                  user,
                  projectUuid,
                  connection,
              )
            : await this.getBitbucketCredentials(user, projectUuid);
        if (
            repository.owner !== credentials.owner ||
            repository.repo !== credentials.repo
        ) {
            throw new ParameterError(
                'The Bitbucket repository changed. Reload the project before writing back.',
            );
        }
        const relativePath = connection.project_sub_path
            .trim()
            .replace(/^\/+|\/+$/g, '');
        const path = relativePath
            .split('/')
            .filter((segment) => segment !== '.')
            .join('/');
        const userName = `${snakeCaseName(user.firstName[0] || '')}${snakeCaseName(user.lastName)}`;
        return {
            ...credentials,
            branch: `lightdash-${userName}-${nanoid(4)}`,
            mainBranch: connection.branch,
            path,
            quoteChar,
            dbtVersion:
                project.dbtVersion === DbtVersionOptionLatest.LATEST
                    ? getLatestSupportDbtVersion()
                    : project.dbtVersion,
            ...(source && { semanticLayer: connection.semanticLayer }),
        };
    }

    private static assertCustomDimensionsSupported(
        customDimensions: CustomDimension[],
    ): void {
        const error = customDimensions
            .map(getCustomDimensionWriteBackError)
            .find((message): message is string => message !== null);
        if (error) {
            throw new ParameterError(error);
        }
    }

    async previewCustomDimensions(
        account: RegisteredAccount,
        projectUuid: UUID,
        customDimensions: CustomDimension[],
        quoteChar: string,
        exploreName?: string,
    ): Promise<ApiCustomDimensionWriteBackPreview['results']> {
        if (customDimensions.length === 0) {
            throw new ParameterError('No custom dimensions found');
        }
        const parsedQuoteChar = yamlQuoteCharSchema.safeParse(quoteChar);
        if (!parsedQuoteChar.success) {
            throw new ParameterError(
                'YAML quote character must be either a single or double quote',
            );
        }
        const yamlQuoteChar = parsedQuoteChar.data;

        const user = toSessionUser(account);
        const { organizationUuid } = await this.getProjectInOrganization(
            user,
            projectUuid,
        );
        const auditedAbility = this.createAuditedAbility(account);
        if (
            auditedAbility.cannot(
                'manage',
                subject('CustomFields', {
                    organizationUuid,
                    projectUuid,
                }),
            )
        ) {
            throw new ForbiddenError();
        }

        GitIntegrationService.assertCustomDimensionsSupported(customDimensions);
        const getExplore = this.createExploreLoader(projectUuid);
        const sourceContext = await this.getExploreWritebackSourceContext(
            user,
            organizationUuid,
            projectUuid,
            customDimensions.map((dimension) => dimension.table),
            getExplore,
            exploreName,
        );
        const source = sourceContext?.source;

        const gitProps = await this.getDbtWritebackGitProps(
            user,
            projectUuid,
            yamlQuoteChar,
            source,
        );
        const writebacks = await this.resolveDimensionWritebacks(
            projectUuid,
            customDimensions,
            sourceContext?.getCurrentExplore ?? getExplore,
            sourceContext !== undefined,
            sourceContext?.getCurrentExplore !== undefined,
        );
        const targets = GitIntegrationService.getWritebackTargets(writebacks);
        const files = await this.openYamlFiles(
            { ...gitProps, projectUuid, branch: gitProps.mainBranch },
            targets,
            source,
        );
        const definitions: Record<string, unknown> = {};
        const builders = await this.getWritebackSqlBuilders(
            projectUuid,
            targets,
        );
        files.forEach((file, table) => {
            const warehouseSqlBuilder = builders.get(table);
            if (!warehouseSqlBuilder)
                throw new ParameterError(
                    `No warehouse connection found for model "${table}".`,
                );
            writebacks
                .filter((item) => item.target.table === table)
                .forEach((item) => {
                    definitions[item.field.id] =
                        file.editor.getCustomDimensionDefinition(
                            item,
                            warehouseSqlBuilder,
                        );
                });
        });

        return {
            yaml: yaml.dump(
                gitProps.semanticLayer === 'lightdash'
                    ? { dimensions: Object.values(definitions) }
                    : definitions,
                { quotingType: yamlQuoteChar },
            ),
        };
    }

    // Keep backward compatibility
    private async getGithubProps(
        user: SessionUser,
        projectUuid: string,
        quoteChar: `"` | `'`,
    ) {
        return this.getGitProps(user, projectUuid, quoteChar);
    }

    async createPullRequest(
        user: SessionUser,
        projectUuid: string,
        quoteChar: `"` | `'`,
        args: CreatePullRequestArgs,
    ): Promise<PullRequestCreated> {
        const { type, fields } = args;
        const typeName =
            type === 'customDimensions' ? 'custom dimension' : 'custom metric';

        if (fields.length === 0) throw new ParseError(`Missing ${typeName}s`);

        const { organizationUuid } = await this.getProjectInOrganization(
            user,
            projectUuid,
        );
        const auditedAbility = this.createAuditedAbility(user);
        if (
            auditedAbility.cannot(
                'manage',
                subject('CustomFields', {
                    organizationUuid,
                    projectUuid,
                }),
            )
        ) {
            throw new ForbiddenError();
        }

        if (args.type === 'customDimensions') {
            GitIntegrationService.assertCustomDimensionsSupported(args.fields);
        }
        const getExplore = this.createExploreLoader(projectUuid);
        const writebackFields = GitIntegrationService.toWritebackFields(args);
        const sourceContext = await this.getExploreWritebackSourceContext(
            user,
            organizationUuid,
            projectUuid,
            GitIntegrationService.getFieldTables(writebackFields.fields),
            getExplore,
            args.type === 'customDimensions' ? args.exploreName : undefined,
        );
        const source = sourceContext?.source;
        const gitProps = await this.getDbtWritebackGitProps(
            user,
            projectUuid,
            quoteChar,
            source,
        );

        // Every file is rendered against the base branch before a branch
        // exists, so a refused field leaves nothing behind on Git.
        const writebacks = await this.resolveWritebacks(
            projectUuid,
            writebackFields,
            sourceContext?.getCurrentExplore ?? getExplore,
            sourceContext !== undefined,
            sourceContext?.getCurrentExplore !== undefined,
        );
        const baseCommitSha =
            await GitIntegrationService.getBaseCommitSha(gitProps);
        const updates = await this.prepareFileUpdates(
            { ...gitProps, projectUuid, branch: gitProps.mainBranch },
            writebacks,
            source,
        );
        await GitIntegrationService.createBranchFrom(gitProps, baseCommitSha);
        await GitIntegrationService.updatePreparedFiles(
            updates,
            gitProps.branch,
        );

        const fieldsInfo =
            fields.length === 1
                ? `\`${fields[0].name}\` ${typeName}`
                : `${fields.length} ${typeName}s`;
        const containsCustomBins =
            args.type === 'customDimensions' &&
            args.fields.some(isCustomBinDimension);
        const replacementGuidance = containsCustomBins
            ? '> ℹ️ **Existing saved charts keep their custom bin dimensions.** Lightdash does not automatically replace them with these YAML dimensions, so their current bin ordering remains unchanged. Use the new dimensions after refreshing the project, and define a separate numeric ordering dimension in your model when bin order matters.'
            : `> ⚠️ **Note: Do not change the \`label\` or \`id\` of your ${typeName}s in this pull request.** Your ${typeName}s _will not be replaced_ with YAML ${typeName}s if you change the \`label\` or \`id\` of the ${typeName}s in this pull request. Lightdash requires the IDs and labels to match 1:1 in order to replace custom ${typeName}s with YAML ${typeName}s.`;
        const eventProperties: WriteBackEvent['properties'] = {
            name: fieldsInfo,
            projectId: projectUuid,
            organizationId: user.organizationUuid!,
            context: QueryExecutionContext.EXPLORE,
        };
        try {
            const createPullRequest = {
                [DbtProjectType.GITHUB]: GithubClient.createPullRequest,
                [DbtProjectType.GITLAB]: GitlabClient.createPullRequest,
                [DbtProjectType.BITBUCKET]: BitbucketClient.createPullRequest,
            }[gitProps.type];
            const pullRequest: {
                html_url: string;
                title: string;
                number: number;
            } = await createPullRequest({
                ...gitProps,
                title: `Adds ${fieldsInfo}`,
                body: `Created by Lightdash, this pull request adds ${fieldsInfo} to the ${gitProps.semanticLayer === 'lightdash' ? 'native Lightdash' : 'dbt'} model.
Triggered by user ${user.firstName} ${user.lastName} (${user.email})

${replacementGuidance}`,
                head: gitProps.branch,
                base: gitProps.mainBranch,
            });

            Logger.debug(
                `Successfully created ${
                    gitProps.type === DbtProjectType.GITLAB
                        ? 'merge request'
                        : 'pull request'
                } #${pullRequest.number} in ${gitProps.owner}/${gitProps.repo}`,
            );

            this.analytics.track({
                event: 'write_back.created',
                userId: user.userUuid,
                properties: {
                    ...eventProperties,
                    [`${type}Count`]: fields.length,
                },
            });
            await this.recordPullRequest({
                user,
                projectUuid,
                type: gitProps.type,
                owner: gitProps.owner,
                repo: gitProps.repo,
                prNumber: pullRequest.number,
                prUrl: pullRequest.html_url,
                source:
                    type === 'customMetrics'
                        ? PullRequestSource.CUSTOM_METRIC
                        : PullRequestSource.CUSTOM_DIMENSION,
            });
            return {
                prTitle: pullRequest.title,
                prUrl: pullRequest.html_url,
            };
        } catch (e) {
            this.analytics.track({
                event: 'write_back.error',
                userId: user.userUuid,
                properties: {
                    ...eventProperties,
                    error: getErrorMessage(e),
                },
            });
            throw e;
        }
    }

    private static removeExtraSlashes(str: string): string {
        return str
            .replace(/\/{2,}/g, '/') // Removes duplicated slashes
            .replace(/^\//, ''); // Remove first / if it exists, this is needed to commit files in Github.
    }

    private static getFilePath(
        path: string,
        name: string,
        extension: 'sql' | 'yml',
    ) {
        const filePath = `${path}/models/lightdash/${snakeCaseName(
            name,
        )}.${extension}`;
        return GitIntegrationService.removeExtraSlashes(filePath);
    }

    private static buildSqlModelContent(sql: string): string {
        return `
{{
  config(
    tags=['created-by-lightdash']
  )
}}

${sql}
`;
    }

    private static buildYamlModelContent({
        name,
        columns,
        quoteChar,
    }: {
        name: string;
        columns: VizColumn[];
        quoteChar: GitProps['quoteChar'];
    }): string {
        return new DbtSchemaEditor(`version: 2`)
            .addModel({
                name: snakeCaseName(name),
                description: `SQL model for ${friendlyName(name)}`,
                meta: {
                    label: friendlyName(name),
                },
                columns: columns.map((c) => ({
                    name: c.reference,
                    meta: {
                        dimension: {
                            type: c.type,
                        },
                    },
                })),
            })
            .toString({
                quoteChar,
            });
    }

    private static async createSqlFile({
        gitProps,
        name,
        sql,
    }: {
        gitProps: GitProps;
        name: string;
        sql: string;
    }) {
        const fileName = GitIntegrationService.getFilePath(
            gitProps.path,
            name,
            'sql',
        );

        const checkFileDoesNotExist =
            gitProps.type === DbtProjectType.GITHUB
                ? GithubClient.checkFileDoesNotExist
                : GitlabClient.checkFileDoesNotExist;

        await checkFileDoesNotExist({
            ...gitProps,
            path: fileName,
        });

        const content = GitIntegrationService.buildSqlModelContent(sql);

        const message = `Created file ${fileName} `;

        const createFile =
            gitProps.type === DbtProjectType.GITHUB
                ? GithubClient.createFile
                : GitlabClient.createFile;
        return createFile({
            ...gitProps,
            fileName,
            content,
            message,
        });
    }

    private static async createYmlFile({
        gitProps,
        name,
        columns,
    }: {
        gitProps: GitProps;
        name: string;
        columns: VizColumn[];
    }) {
        const fileName = GitIntegrationService.getFilePath(
            gitProps.path,
            name,
            'yml',
        );

        const checkFileDoesNotExist =
            gitProps.type === DbtProjectType.GITHUB
                ? GithubClient.checkFileDoesNotExist
                : GitlabClient.checkFileDoesNotExist;

        await checkFileDoesNotExist({
            ...gitProps,
            path: fileName,
        });

        const content = GitIntegrationService.buildYamlModelContent({
            name,
            columns,
            quoteChar: gitProps.quoteChar,
        });

        const message = `Created file ${fileName} `;

        const createFile =
            gitProps.type === DbtProjectType.GITHUB
                ? GithubClient.createFile
                : GitlabClient.createFile;
        return createFile({
            ...gitProps,
            fileName,
            content,
            message,
        });
    }

    private async assertSqlModelWritebackSupported(
        projectUuid: string,
    ): Promise<void> {
        const { dbtConnection } = await this.projectModel.get(projectUuid);
        if (
            dbtConnection.type === DbtProjectType.GITHUB &&
            dbtConnection.semanticLayer === 'lightdash'
        ) {
            throw new ParameterError(
                'SQL Runner model creation is only supported for dbt projects.',
            );
        }
    }

    private static async createBitbucketSqlModel({
        gitProps,
        name,
        sql,
        columns,
    }: {
        gitProps: Extract<
            DbtWritebackGitProps,
            { type: DbtProjectType.BITBUCKET }
        >;
        name: string;
        sql: string;
        columns: VizColumn[];
    }): Promise<void> {
        const changes: BitbucketClient.BitbucketFileChange[] = [
            {
                action: 'upsert',
                path: GitIntegrationService.getFilePath(
                    gitProps.path,
                    name,
                    'sql',
                ),
                content: GitIntegrationService.buildSqlModelContent(sql),
            },
            {
                action: 'upsert',
                path: GitIntegrationService.getFilePath(
                    gitProps.path,
                    name,
                    'yml',
                ),
                content: GitIntegrationService.buildYamlModelContent({
                    name,
                    columns,
                    quoteChar: gitProps.quoteChar,
                }),
            },
        ];
        const parent = await BitbucketClient.getBranch(gitProps);
        await Promise.all(
            changes.map(async (change) => {
                try {
                    await BitbucketClient.getFileContent({
                        ...gitProps,
                        fileName: change.path,
                    });
                } catch (error) {
                    if (error instanceof NotFoundError) {
                        return;
                    }
                    throw error;
                }
                throw new AlreadyExistsError(
                    `File ${change.path} already exists`,
                );
            }),
        );
        await BitbucketClient.commitFiles({
            ...gitProps,
            expectedParent: parent.target.hash,
            message: `Created SQL and YML model for ${name}`,
            changes,
        });
    }

    async createPullRequestFromSql(
        user: SessionUser,
        projectUuid: string,
        name: string,
        sql: string,
        columns: VizColumn[],
        quoteChar: `"` | `'` = '"',
    ): Promise<PullRequestCreated> {
        await this.getProjectInOrganization(user, projectUuid);
        const gitProps = await this.getDbtWritebackGitProps(
            user,
            projectUuid,
            quoteChar,
        );
        await this.assertSqlModelWritebackSupported(projectUuid);
        await GitIntegrationService.createBranch(gitProps);

        if (gitProps.type === DbtProjectType.BITBUCKET) {
            await GitIntegrationService.createBitbucketSqlModel({
                gitProps,
                name,
                sql,
                columns,
            });
        } else {
            await GitIntegrationService.createSqlFile({
                gitProps,
                name,
                sql,
            });
            await GitIntegrationService.createYmlFile({
                gitProps,
                name,
                columns,
            });
        }
        Logger.debug(
            `Creating ${
                gitProps.type === DbtProjectType.GITLAB
                    ? 'merge request'
                    : 'pull request'
            } from branch ${gitProps.branch} to ${gitProps.mainBranch} in ${
                gitProps.owner
            }/${gitProps.repo}`,
        );
        const eventProperties: WriteBackEvent['properties'] = {
            name,
            projectId: projectUuid,
            organizationId: user.organizationUuid!,
            context: QueryExecutionContext.SQL_RUNNER,
        };
        try {
            const createPullRequest = {
                [DbtProjectType.GITHUB]: GithubClient.createPullRequest,
                [DbtProjectType.GITLAB]: GitlabClient.createPullRequest,
                [DbtProjectType.BITBUCKET]: BitbucketClient.createPullRequest,
            }[gitProps.type];

            const pullRequest: {
                html_url: string;
                title: string;
                number: number;
            } = await createPullRequest({
                ...gitProps,
                title: `Creates \`${name}\` SQL and YML model`,
                body: `Created by Lightdash, this pull request introduces a new SQL file and a corresponding Lightdash \`.yml\` configuration file.

Triggered by user ${user.firstName} ${user.lastName} (${user.email})
        `,
                head: gitProps.branch,
                base: gitProps.mainBranch,
            });

            Logger.debug(
                `Successfully created ${
                    gitProps.type === DbtProjectType.GITLAB
                        ? 'merge request'
                        : 'pull request'
                } #${pullRequest.number} in ${gitProps.owner}/${gitProps.repo}`,
            );

            this.analytics.track({
                event: 'write_back.created',
                userId: user.userUuid,
                properties: eventProperties,
            });
            await this.recordPullRequest({
                user,
                projectUuid,
                type: gitProps.type,
                owner: gitProps.owner,
                repo: gitProps.repo,
                prNumber: pullRequest.number,
                prUrl: pullRequest.html_url,
                source: PullRequestSource.SQL_RUNNER,
            });
            return {
                prTitle: pullRequest.title,
                prUrl: pullRequest.html_url,
            };
        } catch (e) {
            this.analytics.track({
                event: 'write_back.error',
                userId: user.userUuid,
                properties: {
                    ...eventProperties,
                    error: getErrorMessage(e),
                },
            });
            throw e;
        }
    }

    async writeBackPreview(
        user: SessionUser,
        projectUuid: string,
        name: string,
    ): Promise<ApiGithubDbtWritePreview['results']> {
        await this.getProjectInOrganization(user, projectUuid);
        await this.assertSqlModelWritebackSupported(projectUuid);
        const project = await this.projectModel.get(projectUuid);
        if (project.dbtConnection.type === DbtProjectType.BITBUCKET) {
            const { owner, repo, path } = await this.getDbtWritebackGitProps(
                user,
                projectUuid,
                '"',
            );
            return {
                url: `https://bitbucket.org/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`,
                owner,
                repo,
                path: GitIntegrationService.removeExtraSlashes(
                    `${path}/models/lightdash`,
                ),
                files: [
                    GitIntegrationService.getFilePath(path, name, 'sql'),
                    GitIntegrationService.getFilePath(path, name, 'yml'),
                ],
            };
        }
        const { owner, repo, path, type, hostDomain } =
            await this.getProjectRepo(projectUuid);

        const baseUrl =
            type === DbtProjectType.GITHUB
                ? `https://github.com/${owner}/${repo}`
                : `https://${hostDomain || 'gitlab.com'}/${owner}/${repo}`;

        return {
            url: baseUrl,
            repo,
            path: `${path}/models/lightdash`,
            files: [
                GitIntegrationService.getFilePath(path, name, 'sql'),
                GitIntegrationService.getFilePath(path, name, 'yml'),
            ],
            owner,
        };
    }

    async getBranches(user: SessionUser, projectUuid: string) {
        await this.getProjectInOrganization(user, projectUuid);
        const gitProps = await this.getGitProps(user, projectUuid, '"');

        const getBranches =
            gitProps.type === DbtProjectType.GITHUB
                ? GithubClient.getBranches
                : GitlabClient.getBranches;

        const branches: Array<{ name: string }> = await getBranches(gitProps);

        return branches.map((branch) => branch.name);
    }

    private async assertCanViewProjectSourceCode(
        user: SessionUser,
        projectUuid: string,
    ): Promise<void> {
        const { organizationUuid } = await this.getProjectInOrganization(
            user,
            projectUuid,
        );
        if (
            this.createAuditedAbility(user).cannot(
                'view',
                subject('SourceCode', {
                    organizationUuid,
                    projectUuid,
                }),
            )
        ) {
            throw new ForbiddenError();
        }
    }

    async getBitbucketCredentials(
        user: SessionUser,
        projectUuid: string,
    ): Promise<
        BitbucketClient.BitbucketCredentials & {
            type: DbtProjectType.BITBUCKET;
        }
    > {
        await this.assertCanViewProjectSourceCode(user, projectUuid);
        const project =
            await this.projectModel.getWithSensitiveFields(projectUuid);
        return {
            ...BitbucketClient.resolveBitbucketCredentials(
                project.dbtConnection,
            ),
            type: DbtProjectType.BITBUCKET,
        };
    }

    private async getSourceBitbucketCredentials(
        user: SessionUser,
        projectUuid: string,
        sourceConnection: DbtProjectConfig,
    ): Promise<
        BitbucketClient.BitbucketCredentials & {
            type: DbtProjectType.BITBUCKET;
        }
    > {
        await this.assertCanViewProjectSourceCode(user, projectUuid);
        return {
            ...BitbucketClient.resolveBitbucketCredentials(sourceConnection),
            type: DbtProjectType.BITBUCKET,
        };
    }

    /**
     * Get git credentials for a project (without generating a new branch name)
     * This is used for read/write operations on existing branches
     */
    async getGitCredentials(
        user: SessionUser,
        projectUuid: string,
        options?: { preferUserToken?: boolean },
    ): Promise<{
        owner: string;
        repo: string;
        token: string;
        installationId?: string;
        hostDomain?: string;
        type: DbtProjectType.GITHUB | DbtProjectType.GITLAB;
    }> {
        const { organizationUuid, ...repository } = await this.getProjectRepo(
            projectUuid,
            user,
        );
        return this.getGitCredentialsForRepository(
            user,
            organizationUuid,
            repository,
            async () => {
                const project =
                    await this.projectModel.getWithSensitiveFields(projectUuid);
                return (
                    project.dbtConnection as
                        | DbtGithubProjectConfig
                        | DbtGitlabProjectConfig
                ).personal_access_token;
            },
            options,
        );
    }

    private async getSourceGitCredentials(
        user: SessionUser,
        projectUuid: string,
        source: ExploreWritebackSource,
    ) {
        const { organizationUuid } =
            await this.projectModel.getSummary(projectUuid);
        const sourceConnection = source.dbtConnection as
            | DbtGithubProjectConfig
            | DbtGitlabProjectConfig;
        return this.getGitCredentialsForRepository(
            user,
            organizationUuid,
            GitIntegrationService.getGitRepository(
                sourceConnection,
                `dbt source "${source.name}"`,
            ),
            async () => sourceConnection.personal_access_token,
            { preferUserToken: true },
        );
    }

    private async getGitCredentialsForRepository(
        user: SessionUser,
        organizationUuid: string,
        { owner, repo, hostDomain, type }: GitRepository,
        getPersonalAccessToken: () => Promise<string | undefined>,
        options?: { preferUserToken?: boolean },
    ): Promise<{
        owner: string;
        repo: string;
        token: string;
        installationId?: string;
        hostDomain?: string;
        type: DbtProjectType.GITHUB | DbtProjectType.GITLAB;
    }> {
        if (organizationUuid !== user.organizationUuid) {
            throw new ForbiddenError();
        }
        let token: string = '';
        let installationId: string | undefined;

        if (type === DbtProjectType.GITHUB) {
            if (options?.preferUserToken) {
                // When the user has linked their personal GitHub account, act
                // as them so commits and PRs are attributed to the real
                // author. A user-to-server token only reaches repos the user
                // can access AND the app is installed on, so verify repo
                // access first and fall back to the app bot when it's missing.
                const userToken = await this.githubAppService.getValidUserToken(
                    user.userUuid,
                    organizationUuid,
                );
                if (
                    userToken &&
                    (await GithubClient.userTokenHasRepoAccess(
                        userToken,
                        owner,
                        repo,
                    ))
                ) {
                    return {
                        owner,
                        repo,
                        token: userToken,
                        installationId: undefined,
                        hostDomain,
                        type,
                    };
                }
            }
            try {
                installationId = await this.getInstallationId(user);
                token = await this.getOrUpdateToken(organizationUuid);
            } catch {
                token = (await getPersonalAccessToken()) || '';
                if (!token) {
                    throw new ParameterError(
                        'Invalid personal access token for GitHub project',
                    );
                }
            }
        } else if (type === DbtProjectType.GITLAB) {
            token = (await getPersonalAccessToken()) || '';
            if (!token) {
                throw new ParameterError(
                    'Invalid personal access token for GitLab project',
                );
            }
        } else {
            throw new ParameterError(`Unsupported project type: ${type}`);
        }

        return {
            owner,
            repo,
            token,
            installationId,
            hostDomain,
            type,
        };
    }

    /**
     * List branches for a project's repository with protected status
     */
    async listBranchesForProject(
        user: SessionUser,
        projectUuid: string,
    ): Promise<GitBranch[]> {
        const project = await this.getProjectInOrganization(user, projectUuid);
        const auditedAbility = this.createAuditedAbility(user);
        if (
            auditedAbility.cannot(
                'view',
                subject('SourceCode', {
                    organizationUuid: project.organizationUuid,
                    projectUuid,
                }),
            )
        ) {
            throw new ForbiddenError();
        }

        const creds = await this.getGitCredentials(user, projectUuid);

        const getBranches =
            creds.type === DbtProjectType.GITHUB
                ? GithubClient.getBranches
                : GitlabClient.getBranches;

        const branches = await getBranches({
            owner: creds.owner,
            repo: creds.repo,
            installationId: creds.installationId,
            token: creds.token,
            hostDomain: creds.hostDomain,
        });

        const protectedBranch = await this.getProtectedBranch(project);

        return branches.map(
            (branch: { name: string; protected?: boolean }) => ({
                name: branch.name,
                isProtected:
                    (branch.protected ?? false) ||
                    branch.name === protectedBranch,
            }),
        );
    }

    /**
     * Get file content or directory listing
     */
    async getFileOrDirectory(
        user: SessionUser,
        projectUuid: string,
        branch: string,
        path?: string,
    ): Promise<GitFileOrDirectory> {
        const { organizationUuid } = await this.getProjectInOrganization(
            user,
            projectUuid,
        );
        const auditedAbility = this.createAuditedAbility(user);
        if (
            auditedAbility.cannot(
                'view',
                subject('SourceCode', {
                    organizationUuid,
                    projectUuid,
                    metadata: { branch, path },
                }),
            )
        ) {
            throw new ForbiddenError();
        }

        const creds = await this.getGitCredentials(user, projectUuid);
        const targetPath = path || '';

        // Try to get file content first
        try {
            const getFileContent =
                creds.type === DbtProjectType.GITHUB
                    ? GithubClient.getFileContent
                    : GitlabClient.getFileContent;

            const { content, sha } = await getFileContent({
                fileName: targetPath,
                owner: creds.owner,
                repo: creds.repo,
                branch,
                installationId: creds.installationId,
                token: creds.token,
                hostDomain: creds.hostDomain,
            });

            return {
                type: 'file',
                content,
                sha,
                path: targetPath,
            };
        } catch (error) {
            // If it's not a file, try as directory
            if (error instanceof ParameterError) {
                // "Path is not a directory" error from getFileContent means it's a file
                throw error;
            }
        }

        // Try to get directory contents
        const getDirectoryContents =
            creds.type === DbtProjectType.GITHUB
                ? GithubClient.getDirectoryContents
                : GitlabClient.getDirectoryContents;

        const entries = await getDirectoryContents({
            owner: creds.owner,
            repo: creds.repo,
            branch,
            path: targetPath,
            installationId: creds.installationId,
            token: creds.token,
            hostDomain: creds.hostDomain,
        });

        return {
            type: 'directory',
            entries: entries.map((entry) => ({
                name: entry.name,
                path: entry.path,
                type: entry.type === 'dir' ? 'dir' : 'file',
                size: entry.size,
                sha: entry.sha,
            })),
        };
    }

    /**
     * Save (create or update) a file in the repository
     */
    async saveFile(
        user: SessionUser,
        projectUuid: string,
        branch: string,
        path: string,
        content: string,
        sha?: string,
        message?: string,
        encoding?: 'base64',
    ): Promise<{ sha: string; path: string }> {
        const project = await this.getProjectInOrganization(user, projectUuid);
        const auditedAbility = this.createAuditedAbility(user);
        const protectedBranch = await this.getProtectedBranch(project);
        const isProtectedBranch = branch === protectedBranch;

        if (
            auditedAbility.cannot(
                'manage',
                subject('SourceCode', {
                    organizationUuid: project.organizationUuid,
                    projectUuid,
                    isProtectedBranch,
                    metadata: { branch, path, sha },
                }),
            )
        ) {
            throw new ForbiddenError(
                `Cannot write to protected branch "${protectedBranch}". ` +
                    `Please use a feature branch and submit changes via pull request.`,
            );
        }

        const creds = await this.getGitCredentials(user, projectUuid, {
            preferUserToken: true,
        });
        const commitMessage =
            message || (sha ? `Update ${path}` : `Create ${path}`);

        if (sha) {
            // Update existing file
            const updateFile =
                creds.type === DbtProjectType.GITHUB
                    ? GithubClient.updateFile
                    : GitlabClient.updateFile;

            const response = await updateFile({
                owner: creds.owner,
                repo: creds.repo,
                fileName: path,
                content,
                encoding,
                fileSha: sha,
                branch,
                message: commitMessage,
                installationId: creds.installationId,
                token: creds.token,
                hostDomain: creds.hostDomain,
            });

            const newSha =
                creds.type === DbtProjectType.GITHUB
                    ? (response as { data: { content: { sha: string } } }).data
                          .content.sha
                    : sha; // GitLab doesn't return new SHA in same format

            Logger.debug(
                `Successfully updated file ${path} in ${creds.owner}/${creds.repo} (branch: ${branch})`,
            );

            return { sha: newSha, path };
        }

        // Create new file
        const createFile =
            creds.type === DbtProjectType.GITHUB
                ? GithubClient.createFile
                : GitlabClient.createFile;

        const response = await createFile({
            owner: creds.owner,
            repo: creds.repo,
            fileName: path,
            content,
            encoding,
            branch,
            message: commitMessage,
            installationId: creds.installationId,
            token: creds.token,
            hostDomain: creds.hostDomain,
        });

        const newSha =
            creds.type === DbtProjectType.GITHUB
                ? (response as { data: { content: { sha: string } } }).data
                      .content.sha
                : ''; // GitLab returns different structure

        Logger.debug(
            `Successfully created file ${path} in ${creds.owner}/${creds.repo} (branch: ${branch})`,
        );

        return { sha: newSha, path };
    }

    /**
     * Delete a file from the repository
     */
    async deleteFileFromRepo(
        user: SessionUser,
        projectUuid: string,
        branch: string,
        path: string,
        sha: string,
        message?: string,
    ): Promise<void> {
        const project = await this.getProjectInOrganization(user, projectUuid);
        const auditedAbility = this.createAuditedAbility(user);
        const protectedBranch = await this.getProtectedBranch(project);
        const isProtectedBranch = branch === protectedBranch;

        if (
            auditedAbility.cannot(
                'manage',
                subject('SourceCode', {
                    organizationUuid: project.organizationUuid,
                    projectUuid,
                    isProtectedBranch,
                    metadata: { branch, path, sha },
                }),
            )
        ) {
            throw new ForbiddenError(
                `Cannot delete from protected branch "${protectedBranch}". ` +
                    `Please use a feature branch and submit changes via pull request.`,
            );
        }

        const creds = await this.getGitCredentials(user, projectUuid, {
            preferUserToken: true,
        });
        const commitMessage = message || `Delete ${path}`;

        const deleteFile =
            creds.type === DbtProjectType.GITHUB
                ? GithubClient.deleteFile
                : GitlabClient.deleteFile;

        await deleteFile({
            owner: creds.owner,
            repo: creds.repo,
            path,
            sha,
            branch,
            message: commitMessage,
            installationId: creds.installationId,
            token: creds.token,
            hostDomain: creds.hostDomain,
        });

        Logger.debug(
            `Successfully deleted file ${path} in ${creds.owner}/${creds.repo} (branch: ${branch})`,
        );
    }

    /**
     * Create a new branch from a source branch
     */
    async createBranchFromSource(
        user: SessionUser,
        projectUuid: string,
        branchName: string,
        sourceBranch: string,
    ): Promise<GitBranch> {
        const { organizationUuid } = await this.getProjectInOrganization(
            user,
            projectUuid,
        );
        const auditedAbility = this.createAuditedAbility(user);
        if (
            auditedAbility.cannot(
                'manage',
                subject('SourceCode', {
                    organizationUuid,
                    projectUuid,
                    isProtectedBranch: false,
                    metadata: { branchName, sourceBranch },
                }),
            )
        ) {
            throw new ForbiddenError();
        }

        const creds = await this.getGitCredentials(user, projectUuid, {
            preferUserToken: true,
        });

        // Get the latest commit from the source branch
        const getLastCommit =
            creds.type === DbtProjectType.GITHUB
                ? GithubClient.getLastCommit
                : GitlabClient.getLastCommit;

        const { sha: commitSha } = await getLastCommit({
            owner: creds.owner,
            repo: creds.repo,
            branch: sourceBranch,
            installationId: creds.installationId,
            token: creds.token,
            hostDomain: creds.hostDomain,
        });

        Logger.debug(
            `Creating branch ${branchName} from ${sourceBranch} (commit: ${commitSha}) in ${creds.owner}/${creds.repo}`,
        );

        // Create the new branch
        const createBranch =
            creds.type === DbtProjectType.GITHUB
                ? GithubClient.createBranch
                : GitlabClient.createBranch;

        await createBranch({
            branch: branchName,
            owner: creds.owner,
            repo: creds.repo,
            sha: commitSha,
            installationId: creds.installationId,
            token: creds.token,
            hostDomain: creds.hostDomain,
        });

        Logger.debug(
            `Successfully created branch ${branchName} in ${creds.owner}/${creds.repo}`,
        );

        return {
            name: branchName,
            isProtected: false, // Newly created branches are never protected
        };
    }

    /**
     * Create a pull request from a branch to the default branch
     */
    async createPullRequestFromBranch(
        user: SessionUser,
        projectUuid: string,
        branch: string,
        title: string,
        description: string,
        source: PullRequestSource = PullRequestSource.SOURCE_EDITOR,
    ): Promise<PullRequestCreated> {
        const project = await this.getProjectInOrganization(user, projectUuid);
        const auditedAbility = this.createAuditedAbility(user);
        if (
            auditedAbility.cannot(
                'manage',
                subject('SourceCode', {
                    organizationUuid: project.organizationUuid,
                    projectUuid,
                    isProtectedBranch: false,
                    metadata: { branch },
                }),
            )
        ) {
            throw new ForbiddenError();
        }

        const creds = await this.getGitCredentials(user, projectUuid, {
            preferUserToken: true,
        });
        const protectedBranch = await this.getProtectedBranch(project);

        Logger.debug(
            `Creating pull request from branch ${branch} to ${protectedBranch} in ${creds.owner}/${creds.repo}`,
        );

        const createPullRequest =
            creds.type === DbtProjectType.GITHUB
                ? GithubClient.createPullRequest
                : GitlabClient.createPullRequest;

        const fullDescription = `${description}

Triggered by user ${user.firstName} ${user.lastName} (${user.email})

🤖 Created with Lightdash`;

        const pullRequest = await createPullRequest({
            owner: creds.owner,
            repo: creds.repo,
            title,
            body: fullDescription,
            head: branch,
            base: protectedBranch,
            installationId: creds.installationId,
            token: creds.token,
        });

        Logger.debug(
            `Successfully created pull request #${pullRequest.number} in ${creds.owner}/${creds.repo}`,
        );

        this.analytics.track({
            event: 'source_code.branch_pull_request_created',
            userId: user.userUuid,
            properties: {
                organizationId: user.organizationUuid!,
                projectId: projectUuid,
                branch,
                baseBranch: protectedBranch,
                gitProvider: creds.type,
            },
        });

        await this.recordPullRequest({
            user,
            projectUuid,
            type: creds.type,
            owner: creds.owner,
            repo: creds.repo,
            prNumber: pullRequest.number,
            prUrl: pullRequest.html_url,
            source,
        });

        return {
            prTitle: pullRequest.title,
            prUrl: pullRequest.html_url,
        };
    }

    // Provider-side lookup so a branch whose PR was opened by another
    // instance (or before a database reset) can be adopted. GitHub only.
    async findOpenPullRequestForBranch(
        user: SessionUser,
        projectUuid: string,
        branch: string,
    ): Promise<{ prNumber: number; prUrl: string } | null> {
        const creds = await this.getGitCredentials(user, projectUuid, {
            preferUserToken: true,
        });
        if (creds.type !== DbtProjectType.GITHUB) return null;
        const pullRequest = await GithubClient.findOpenPullRequestByHead({
            owner: creds.owner,
            repo: creds.repo,
            head: branch,
            installationId: creds.installationId,
            token: creds.token,
        });
        return pullRequest
            ? { prNumber: pullRequest.number, prUrl: pullRequest.url }
            : null;
    }
}
