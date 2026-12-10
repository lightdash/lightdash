import { subject } from '@casl/ability';
import {
    AgentActorSurface,
    assertUnreachable,
    DbtProjectType,
    DEFAULT_PROJECT_DBT_SOURCE_NAME,
    ForbiddenError,
    getErrorMessage,
    isAiWritebackRunInProgress,
    isExploreError,
    isGitProjectType,
    isUserWithOrg,
    MissingConfigError,
    NotFoundError,
    ParameterError,
    PullRequestProvider,
    PullRequestSource,
    RequestMethod,
    UnexpectedServerError,
    WarehouseTypes,
    type AiWritebackDbtSourceOption,
    type AiWritebackPipelineJobPayload,
    type AiWritebackRunResult,
    type AiWritebackRunStatus,
    type AiWritebackStep,
    type AiWritebackWorkstream,
    type ClosePullRequestResult,
    type DbtProjectConfig,
    type Explore,
    type ExploreError,
    type GitRepo,
    type PullRequestWritebackAction,
    type SessionUser,
    type WritebackMergeResult,
} from '@lightdash/common';
import * as Sentry from '@sentry/node';
import type {
    AiWritebackFailureStage,
    LightdashAnalytics,
} from '../../../analytics/LightdashAnalytics';
import { fromSession } from '../../../auth/account/account';
import {
    getRepoDefaultBranch,
    getRepoTree,
    listReposAccessibleToInstallation,
    listReposAccessibleToUser,
} from '../../../clients/github/Github';
import { getGitlabProjects } from '../../../clients/gitlab/Gitlab';
import type { LightdashConfig } from '../../../config/parseConfig';
import { type AgentActionLogModel } from '../../../models/AgentActionLogModel';
import type { GithubAppInstallationsModel } from '../../../models/GithubAppInstallations/GithubAppInstallationsModel';
import type { GitlabAppInstallationsModel } from '../../../models/GitlabAppInstallations/GitlabAppInstallationsModel';
import type { ProjectDbtSourcesModel } from '../../../models/ProjectDbtSourcesModel';
import type { ProjectModel } from '../../../models/ProjectModel/ProjectModel';
import type { PullRequestsModel } from '../../../models/PullRequestsModel';
import type { UserModel } from '../../../models/UserModel';
import type PrometheusMetrics from '../../../prometheus/PrometheusMetrics';
import { type AgentPermissionService } from '../../../services/AgentPermissionService/AgentPermissionService';
import { parseAgentWorkMarker } from '../../../services/AgentPermissionService/agentWorkAuthority';
import {
    agentExecutionContext,
    getContentWriteAgentIdentity,
} from '../../../services/AiAccessService/agentExecutionContext';
import {
    logAgentContentWrite,
    recordAgentRefusal,
} from '../../../services/AiAccessService/logAgentContentWrite';
import { BaseService } from '../../../services/BaseService';
import type { CiService } from '../../../services/CiService/CiService';
import type { GithubAppService } from '../../../services/GithubAppService/GithubAppService';
import type { ProjectService } from '../../../services/ProjectService/ProjectService';
import { startStepTimings } from '../../../utils/stepTimings';
import type { DbAiWritebackRun } from '../../database/entities/ai';
import type { AiWritebackRunModel } from '../../models/AiWritebackRunModel';
import type {
    AiWritebackThreadModel,
    AiWritebackThreadWithPrUrl,
    AiWritebackWorkstreamRow,
    ResumableWritebackThread,
} from '../../models/AiWritebackThreadModel';
import type { SandboxRegistryModel } from '../../models/SandboxRegistryModel';
import type { CommercialSchedulerClient } from '../../scheduler/SchedulerClient';
import { selectWritebackSource } from '../ai/decisions/writebackSource';
import { type OrgAiCopilotConfigResolver } from '../ai/OrgAiCopilotConfigResolver';
import type { AiWritebackWorkstreams } from '../ai/types/aiAgentDependencies';
import { getWritebackConnectionSupport } from '../AiAgentService/writebackConnection';
import {
    anthropicClaudeCodeAllowedHosts,
    buildAnthropicClaudeCodeEnv,
} from '../AppGenerateService/claudeCodeEnv';
import {
    createSandboxManager,
    S3SnapshotStore,
    SandboxCommandError,
    SandboxExpiredError,
    SandboxManager,
    SandboxTimeoutError,
    type AzureSandboxesConfig,
    type PersistentWorkspace,
    type SandboxHandle,
    type SandboxSpec,
} from '../SandboxRuntime';
import {
    type DbtScriptChange,
    type DbtScriptCheck,
} from '../SemanticStudioService/dbtManifestPatch';
import {
    diffLineCounts,
    runCodeMode,
    unifiedDiffs,
    validateSemanticLayerYaml,
    type CodeModeLibraries,
    type CodeModeRepo,
} from './codeMode';
import {
    ALLOWED_TOOLS,
    ASSISTANT_TEXT_TAIL_CHARS,
    CLAUDE_MODEL,
    CLAUDE_SKILLS_DIR,
    COMPILE_STRIPPED_ENV_VARS,
    COMPILE_TIMINGS_PATH,
    COMPILE_WRAPPER_PATH,
    CWD,
    GATHER_REPO_CONTEXT_SANDBOX_PATH,
    GIT_TIMEOUT_MS,
    MAX_CONCURRENT_WORKSTREAM_TURNS_PER_THREAD,
    NATIVE_ALLOWED_TOOLS,
    NATIVE_DISALLOWED_TOOLS,
    PR_DESCRIPTION_PATH,
    PR_TITLE_PATH,
    PROMPT_PATH,
    REPO_CONTEXT_MAX_BYTES,
    REPO_CONTEXT_TIMEOUT_MS,
    RUN_TIMEOUT_MS,
    SANDBOX_TIMEOUT_MS,
    SHARED_SKILL_PATH,
    SKILLS_DIR,
    STDERR_TAIL_BYTES,
    SYSTEM_PROMPT_PATH,
    TMP_PROFILES_DIR,
    WAREHOUSE_SKILL_PATH,
} from './constants';
import { findDeniedCommitPaths } from './deniedPaths';
import {
    WRITEBACK_AGENT_ACCESS_REFUSED_MESSAGE,
    WritebackAccessError,
    WritebackAgentAccessError,
    WritebackCredentialCleanupError,
    WritebackGitNotConnectedError,
    WritebackRunAbortedError,
    WritebackThreadPrClosedError,
} from './errors';
import { validateNativeSandbox } from './nativeValidation';
import { BitbucketProvider } from './providers/BitbucketProvider';
import { GithubProvider, type ApiCheckout } from './providers/GithubProvider';
import { assertSameHost, GitlabProvider } from './providers/GitlabProvider';
import type { GitProvider } from './providers/GitProvider';
import { readStagedChanges } from './providers/sandboxGit';
import { buildGatherRepoContextScript } from './scripts';
import { loadWarehouseSkills, warehouseTypeToSkillKey } from './skills';
import { buildNativeSystemPrompt, buildSystemPrompt } from './templates';
import type {
    AdoptedPullRequest,
    AiWritebackRunArgs,
    AiWritebackSource,
    AiWritebackUsage,
    AppliedChanges,
    CloneTarget,
    CodingAgentConfig,
    GitConnection,
    GitInstallation,
    RepoContext,
    SetStage,
    TurnContext,
} from './types';
import {
    classifyToolStep,
    dbtSandboxVenvBin,
    extractPrMetadata,
    formatWritebackStep,
    interpretAgentEvent,
    parseGithubConnection,
    parseGitlabConnection,
    parsePullNumber,
    parsePullRequestUrl,
    progressTextForStage,
    quoteShellArgument,
    resolvePrMetadataValue,
    resolveSandboxAnthropicConfig,
    resolveSandboxDbtVersion,
    resolveSandboxTemplateRef,
    resolveWritebackAgentPermissionsApply,
    sourceRevision,
    splitStreamBuffer,
    summarizeRepoListing,
    summarizeToolInput,
} from './utils';
import { createWritebackAgentDeliveryGuard } from './writebackAgentWork';

export type { AiWritebackRunArgs, AiWritebackSource } from './types';

// What to snapshot between turns: the whole cloned repo at CWD (working tree +
// .git feature branch + the agent's .claude session dir), minus re-derivable
// deps. Resume restores this tarball, so no re-clone is needed.
const WRITEBACK_WORKSPACE: PersistentWorkspace = {
    include: [CWD],
    exclude: ['node_modules'],
};

// A run only lingers non-terminal past the pipeline job's own 30-min timeout
// when the worker died before it could be finalized. Sweep well beyond that
// hard timeout so an in-flight or just-timing-out run is never falsely errored.
const STALE_RUN_THRESHOLD_MINUTES = 45;

/** What a read-only script printed, and which branch it read. */
export type ScriptRead = {
    branch: string;
    onPullRequest: boolean;
    logs: string[];
    error: string | null;
};

export type ScriptSave =
    | { status: 'script_failed'; error: string; logs: string[] }
    /** A dry run's change as a unified diff per file, bounded in size. */
    | { status: 'checked'; diffs: string[] }
    | {
          status: 'saved';
          result: AiWritebackRunResult;
          changedModels: string[];
          /** What the change compiled to before it was committed; null when it was not compiled. */
          explores: (Explore | ExploreError)[] | null;
          /** False when only dbt can check the change, so it was committed unchecked. */
          checked: boolean;
      };

const STALE_RUN_ERROR_MESSAGE =
    'This change stopped unexpectedly before it finished, most likely because the server restarted mid-run. Please ask again to retry.';

// Maps the applied-changes outcome to the PR action surfaced to the user: a
// fresh PR is 'opened', a resumed thread or adopted pasted-link PR is
// 'updated', and no PR touched is null.
const getPrAction = (
    applied: AppliedChanges,
): PullRequestWritebackAction | null => {
    if (!applied.prUrl) {
        return null;
    }
    return applied.prCreated ? 'opened' : 'updated';
};

/**
 * Outcome of `prepareTurn`: either a turn ready to run, or — when the project
 * has several dbt sources and the prompt didn't name one — a request for the
 * caller to choose which source to target.
 */
type PreparedTurn =
    | { kind: 'run'; turn: TurnContext }
    | {
          kind: 'select';
          projectName: string;
          options: AiWritebackDbtSourceOption[];
      };

/** A dbt source a writeback run can target, with its decrypted connection. */
type DbtTargetCandidate = {
    /** `project_dbt_sources` row uuid for an additional source; null for primary. */
    sourceUuid: string | null;
    /** Client-facing id: the project uuid for primary, the row uuid otherwise. */
    optionUuid: string;
    name: string;
    isPrimary: boolean;
    connection: DbtProjectConfig;
};

type AiWritebackServiceDeps = {
    agentPermissionService: Pick<
        AgentPermissionService,
        | 'isRestricted'
        | 'assertOperation'
        | 'loadRequest'
        | 'assertOperationWithRequest'
    >;
    agentActionLogModel: Pick<AgentActionLogModel, 'insert'>;
    lightdashConfig: LightdashConfig;
    analytics: LightdashAnalytics;
    projectModel: ProjectModel;
    projectDbtSourcesModel: ProjectDbtSourcesModel;
    githubAppInstallationsModel: GithubAppInstallationsModel;
    githubAppService: GithubAppService;
    gitlabAppInstallationsModel: GitlabAppInstallationsModel;
    aiWritebackThreadModel: AiWritebackThreadModel;
    aiWritebackRunModel: AiWritebackRunModel;
    sandboxRegistryModel: SandboxRegistryModel;
    pullRequestsModel: PullRequestsModel;
    prometheusMetrics?: PrometheusMetrics;
    ciService: CiService;
    projectService: ProjectService;
    userModel: UserModel;
    schedulerClient: CommercialSchedulerClient;
    orgAiCopilotConfigResolver: OrgAiCopilotConfigResolver;
};

/** One repository in the authorized source-code set, plus its scoped token. */
export type SourceCodeRepoAccess = {
    owner: string;
    repo: string;
    defaultBranch: string;
    private: boolean;
    token: string;
};

/**
 * Resolved read-only access to a project's dbt repo for the agent's `exploreRepo`
 * VFS, discriminated by `provider`. The `repoFs` layer creates the matching
 * {@link RepoSource} (GitHub Trees+Contents, or GitLab Trees+Files) from this.
 * GitLab adds `hostDomain` for self-hosted instances; GitHub has none.
 */
export type RepoReadAccess =
    | {
          provider: 'github';
          owner: string;
          repo: string;
          branch: string;
          token: string;
          subPath: string;
      }
    | {
          provider: 'gitlab';
          owner: string;
          repo: string;
          branch: string;
          token: string;
          hostDomain: string;
          subPath: string;
      };

type RepoListing = {
    owner: string;
    repo: string;
    defaultBranch: string;
    private: boolean;
};

const getProjectRepositoryKey = (
    dbtConnection: DbtProjectConfig,
): string | null => {
    if (dbtConnection.type === DbtProjectType.GITHUB) {
        const { owner, repo } = parseGithubConnection(dbtConnection);
        return `${owner}/${repo}`;
    }
    if (dbtConnection.type === DbtProjectType.GITLAB) {
        const { owner, repo } = parseGitlabConnection(dbtConnection);
        return `${owner}/${repo}`;
    }
    return null;
};

/**
 * Build the repositories a project-scoped agent can read. A linked user's own
 * token may read every repository that user can reach. The organization-wide
 * installation token is restricted to the project's configured repository, so
 * project source-code permission never widens to unrelated installation repos.
 */
export const mergeSourceCodeRepoAccess = (
    userRepos: RepoListing[],
    userToken: string | undefined,
    installationRepos: RepoListing[],
    installationToken: string,
    projectRepoKeys: Iterable<string>,
): Map<string, SourceCodeRepoAccess> => {
    const map = new Map<string, SourceCodeRepoAccess>();
    if (userToken) {
        for (const r of userRepos) {
            map.set(`${r.owner}/${r.repo}`.toLowerCase(), {
                owner: r.owner,
                repo: r.repo,
                defaultBranch: r.defaultBranch,
                private: r.private,
                token: userToken,
            });
        }
    }
    const normalizedProjectRepoKeys = new Set(
        [...projectRepoKeys].map((key) => key.toLowerCase()),
    );
    const projectRepos = installationRepos.filter((repo) =>
        normalizedProjectRepoKeys.has(
            `${repo.owner}/${repo.repo}`.toLowerCase(),
        ),
    );
    for (const r of projectRepos) {
        map.set(`${r.owner}/${r.repo}`.toLowerCase(), {
            owner: r.owner,
            repo: r.repo,
            defaultBranch: r.defaultBranch,
            private: r.private,
            token: installationToken,
        });
    }
    return map;
};

/**
 * The concurrency key for a turn: the resolved workstream (resuming the same PR
 * serializes) or `new::repo` for a fresh turn (so an accidental double-open of
 * the same repo still serializes). Null for one-shots (no thread).
 */
export const workstreamLockKey = (
    aiThreadUuid: string | undefined,
    turn: Pick<TurnContext, 'existingRow'>,
    repository: string,
): string | null => {
    if (!aiThreadUuid) return null;
    return turn.existingRow
        ? `${aiThreadUuid}::ws::${turn.existingRow.ai_writeback_thread_uuid}`
        : `${aiThreadUuid}::new::${repository}`;
};

const getRepoContextAnalyticsProperties = (repoContext: RepoContext | null) => {
    if (repoContext === null) {
        return {
            repoContextBytes: null,
            repoContextCapped: null,
            repoContextFileCount: null,
        };
    }
    if (repoContext.kind === 'summarised') {
        return {
            repoContextBytes: repoContext.bytes,
            repoContextCapped: true,
            repoContextFileCount: repoContext.fileCount,
        };
    }
    const { fileCount } = summarizeRepoListing(repoContext.listing);
    if (fileCount === 0) {
        return {
            repoContextBytes: null,
            repoContextCapped: null,
            repoContextFileCount: null,
        };
    }
    return {
        repoContextBytes: Buffer.byteLength(repoContext.listing, 'utf8'),
        repoContextCapped: false,
        repoContextFileCount: fileCount,
    };
};

export class AiWritebackService extends BaseService {
    private readonly agentPermissionService: AiWritebackServiceDeps['agentPermissionService'];

    private readonly agentActionLogModel: Pick<AgentActionLogModel, 'insert'>;

    private readonly lightdashConfig: LightdashConfig;

    private readonly analytics: LightdashAnalytics;

    private readonly projectModel: ProjectModel;

    private readonly projectDbtSourcesModel: ProjectDbtSourcesModel;

    private readonly githubAppInstallationsModel: GithubAppInstallationsModel;

    private readonly gitlabAppInstallationsModel: GitlabAppInstallationsModel;

    private readonly orgAiCopilotConfigResolver: OrgAiCopilotConfigResolver;

    private readonly aiWritebackThreadModel: AiWritebackThreadModel;

    private readonly aiWritebackRunModel: AiWritebackRunModel;

    private readonly sandboxRegistryModel: SandboxRegistryModel;

    private readonly inFlightWorkstreams = new Set<string>();

    // Count of in-flight coding-agent turns per thread, so the per-workstream
    // parallelism above can't spin up an unbounded number of concurrent
    // sandboxes from one conversation (MAX_CONCURRENT_WORKSTREAM_TURNS_PER_THREAD).
    // Single-instance only. Decremented in the run's finally.
    private readonly inFlightTurnsByThread = new Map<string, number>();

    private readonly pullRequestsModel: PullRequestsModel;

    private readonly prometheusMetrics?: PrometheusMetrics;

    private readonly githubProvider: GithubProvider;

    private readonly gitlabProvider: GitlabProvider;

    private readonly bitbucketProvider: BitbucketProvider;

    private readonly githubAppService: GithubAppService;

    private readonly ciService: CiService;

    private readonly projectService: ProjectService;

    private readonly userModel: UserModel;

    private readonly schedulerClient: CommercialSchedulerClient;

    /** Memoized sandbox provider (e2b | docker), selected by SANDBOX_PROVIDER. */
    private sandboxManager: SandboxManager | undefined;

    constructor({
        agentPermissionService,
        agentActionLogModel,
        lightdashConfig,
        analytics,
        projectModel,
        projectDbtSourcesModel,
        githubAppInstallationsModel,
        githubAppService,
        gitlabAppInstallationsModel,
        aiWritebackThreadModel,
        aiWritebackRunModel,
        sandboxRegistryModel,
        pullRequestsModel,
        prometheusMetrics,
        ciService,
        projectService,
        userModel,
        schedulerClient,
        orgAiCopilotConfigResolver,
    }: AiWritebackServiceDeps) {
        super({ serviceName: 'AiWritebackService' });
        this.agentPermissionService = agentPermissionService;
        this.agentActionLogModel = agentActionLogModel;
        this.lightdashConfig = lightdashConfig;
        this.analytics = analytics;
        this.projectModel = projectModel;
        this.projectDbtSourcesModel = projectDbtSourcesModel;
        this.githubAppInstallationsModel = githubAppInstallationsModel;
        this.gitlabAppInstallationsModel = gitlabAppInstallationsModel;
        this.orgAiCopilotConfigResolver = orgAiCopilotConfigResolver;
        this.aiWritebackThreadModel = aiWritebackThreadModel;
        this.aiWritebackRunModel = aiWritebackRunModel;
        this.sandboxRegistryModel = sandboxRegistryModel;
        this.pullRequestsModel = pullRequestsModel;
        this.prometheusMetrics = prometheusMetrics;
        this.githubAppService = githubAppService;
        this.ciService = ciService;
        this.projectService = projectService;
        this.userModel = userModel;
        this.schedulerClient = schedulerClient;
        this.githubProvider = new GithubProvider({
            githubAppInstallationsModel,
            githubAppService,
            logger: this.logger,
        });
        this.bitbucketProvider = new BitbucketProvider({
            projectModel,
            projectDbtSourcesModel,
            logger: this.logger,
        });
        this.gitlabProvider = new GitlabProvider({
            gitlabAppInstallationsModel,
            gitlabConfig: lightdashConfig.gitlab,
            logger: this.logger,
        });
    }

    async closePullRequest(args: {
        user: SessionUser;
        projectUuid: string;
        aiThreadUuid: string;
        prUrl: string;
    }): Promise<ClosePullRequestResult> {
        const agentIdentity = getContentWriteAgentIdentity({
            userUuid: args.user.userUuid,
            organizationUuid: args.user.organizationUuid,
        });
        const run = agentIdentity
            ? await this.aiWritebackRunModel.findLatestByProjectUuidAndPrUrl(
                  args.projectUuid,
                  args.prUrl,
              )
            : null;
        const result = await this.closePullRequestWithProvider(args);
        await logAgentContentWrite({
            model: this.agentActionLogModel,
            agentIdentity,
            projectUuid: args.projectUuid,
            objectType: 'ai_writeback_run',
            objectUuid: run?.ai_writeback_run_uuid ?? null,
            versionUuid: null,
            action: 'close',
        });
        return result;
    }

    private async refuseWriteback(
        user: SessionUser,
        projectUuid: string,
        action: 'update' | 'close',
        reasonCode: string,
        error: Error,
    ): Promise<never> {
        await recordAgentRefusal({
            model: this.agentActionLogModel,
            userUuid: user.userUuid,
            organizationUuid: user.organizationUuid,
            projectUuid,
            objectType: 'ai_writeback_run',
            action,
            policyLayer: 'writeback_policy',
            reasonCode,
            error,
        });
        throw error;
    }

    private async closePullRequestWithProvider(args: {
        user: SessionUser;
        projectUuid: string;
        aiThreadUuid: string;
        prUrl: string;
    }): Promise<ClosePullRequestResult> {
        const { user, projectUuid, aiThreadUuid, prUrl } = args;
        const recorded = await this.pullRequestsModel.findByAiThreadUuidAndUrl(
            aiThreadUuid,
            prUrl,
        );
        if (!recorded) {
            const projectPr = await this.pullRequestsModel.findByProjectAndUrl(
                projectUuid,
                prUrl,
            );
            if (projectPr) {
                return this.refuseWriteback(
                    user,
                    projectUuid,
                    'close',
                    'conversation_binding_mismatch',
                    new ForbiddenError(
                        'This pull request is not a workstream in the current conversation',
                    ),
                );
            }
            return this.ciService.closePullRequest({
                user,
                projectUuid,
                prUrl,
            });
        }
        if (recorded.projectUuid !== projectUuid) {
            return this.refuseWriteback(
                user,
                projectUuid,
                'close',
                'project_binding_mismatch',
                new ForbiddenError(
                    'This pull request does not belong to the current project',
                ),
            );
        }

        if (!isUserWithOrg(user)) {
            throw new WritebackAccessError(
                'no_org',
                'User is not part of an organization',
            );
        }
        const project = await this.projectModel.get(projectUuid);
        await this.assertCanManageSourceCode(
            user,
            project,
            projectUuid,
            'close',
        );

        if (recorded.provider === PullRequestProvider.BITBUCKET) {
            const workstream =
                await this.aiWritebackThreadModel.findByAiThreadUuidAndPrUrl(
                    aiThreadUuid,
                    prUrl,
                );
            if (!workstream) {
                return this.refuseWriteback(
                    user,
                    projectUuid,
                    'close',
                    'conversation_source_missing',
                    new ForbiddenError(
                        'Cannot resolve the Bitbucket source for this conversation',
                    ),
                );
            }
            const candidates = await this.listDbtTargetCandidates(
                projectUuid,
                project,
            );
            const source = candidates.find(
                (candidate) =>
                    candidate.sourceUuid === workstream.project_dbt_source_uuid,
            );
            if (
                !source ||
                source.connection.type !== DbtProjectType.BITBUCKET
            ) {
                return this.refuseWriteback(
                    user,
                    projectUuid,
                    'close',
                    'conversation_source_mismatch',
                    new ForbiddenError(
                        'The Bitbucket source for this conversation is no longer configured',
                    ),
                );
            }
            const connection = this.bitbucketProvider.resolveConnection(
                source.connection,
                {
                    projectUuid,
                    projectDbtSourceUuid: source.sourceUuid,
                },
            );
            const installation =
                await this.bitbucketProvider.resolveInstallation(
                    project.organizationUuid,
                    { user, connection },
                );
            return this.bitbucketProvider.closePullRequest({
                prUrl: recorded.prUrl,
                owner: recorded.owner,
                repo: recorded.repo,
                pullNumber: recorded.prNumber,
                installation,
            });
        }
        const provider =
            recorded.provider === PullRequestProvider.GITLAB
                ? this.gitlabProvider
                : this.githubProvider;
        const installation = await provider.resolveInstallation(
            user.organizationUuid,
        );
        return provider.closePullRequest({
            prUrl: recorded.prUrl,
            owner: recorded.owner,
            repo: recorded.repo,
            pullNumber: recorded.prNumber,
            installation,
        });
    }

    /**
     * Read-only: the raw unified diff of a pull request in the project's repo.
     * Lets the top agent see exactly what a PR contains before deciding how to
     * split, consolidate, or continue changes across pull requests. Delegates to
     * {@link CiService.getPullRequestDiff} — the same path the chat's diff viewer
     * uses — which checks `view:SourceCode` and confirms the URL targets the
     * project's own repository, so it can't read arbitrary repos the
     * installation happens to cover. Returns null when the diff can't be
     * resolved (wrong repo, no installation, unparseable URL).
     */
    async getPullRequestDiff(args: {
        user: SessionUser;
        projectUuid: string;
        prUrl: string;
    }): Promise<string | null> {
        const { user, projectUuid, prUrl } = args;
        return this.ciService.getPullRequestDiff({
            user,
            projectUuid,
            prUrl,
        });
    }

    /**
     * Merge a write-back PR, then auto-sync the dbt project so the merged
     * change goes live without a manual refresh. Delegates the merge itself to
     * {@link CiService} (which owns the PR write guard), and on a successful
     * merge schedules a recompile and fires the `ai_writeback.merged` event. The
     * agent is told the sync runs automatically via the post-merge follow-up
     * prompt, so it doesn't need to call `syncDbtProject` to kick one off.
     */
    async mergePullRequest(args: {
        user: SessionUser;
        projectUuid: string;
        prUrl: string;
        sha?: string;
        /** Whether the compile may save only what the merge changed; false runs the full compile. */
        incrementalCompile: boolean;
    }): Promise<WritebackMergeResult> {
        const { incrementalCompile, ...merge } = args;
        const result = await this.ciService.mergePullRequest(merge);
        if (!result.merged) return { ...result, compileJobUuid: null };
        const compileJobUuid = await this.scheduleCompileAfterMerge(
            args.user,
            args.projectUuid,
            incrementalCompile,
        );
        await this.trackMerged(args.user, args.projectUuid, {
            prUrl: args.prUrl,
            mergeCommitSha: result.sha,
            compileScheduled: compileJobUuid !== null,
        });
        return { ...result, compileJobUuid };
    }

    /**
     * Fire the `ai_writeback.merged` event after a successful merge. Best-effort
     * and self-contained: a successful merge is irreversible, so analytics never
     * throws back into the merge flow. Owner/repo/pullNumber are parsed from the
     * PR URL where possible (github.com links), and left null otherwise.
     */
    private async trackMerged(
        user: SessionUser,
        projectUuid: string,
        properties: {
            prUrl: string;
            mergeCommitSha: string | null;
            compileScheduled: boolean;
        },
    ): Promise<void> {
        let parsed: {
            owner: string;
            repo: string;
            pullNumber: number;
        } | null = null;
        try {
            parsed = parsePullRequestUrl(properties.prUrl);
        } catch {
            parsed = null;
        }
        let threadId: string | null = null;
        let promptId: string | null = null;
        let workstream: AiWritebackWorkstream = 'dbt-writeback';
        try {
            const thread =
                await this.aiWritebackThreadModel.findByProjectUuidAndPrUrl(
                    projectUuid,
                    properties.prUrl,
                );
            workstream = thread?.workstream ?? workstream;
            threadId = thread?.ai_thread_uuid ?? null;
            const run =
                await this.aiWritebackRunModel.findLatestByProjectUuidAndPrUrl(
                    projectUuid,
                    properties.prUrl,
                );
            promptId = run?.prompt_uuid ?? null;
        } catch {
            workstream = 'dbt-writeback';
        }
        this.analytics.track({
            event: 'ai_writeback.merged',
            userId: user.userUuid,
            properties: {
                organizationId: user.organizationUuid ?? '',
                projectId: projectUuid,
                threadId,
                promptId,
                prUrl: properties.prUrl,
                owner: parsed?.owner ?? null,
                repo: parsed?.repo ?? null,
                pullNumber: parsed?.pullNumber ?? null,
                mergeCommitSha: properties.mergeCommitSha,
                compileScheduled: properties.compileScheduled,
                workstream,
            },
        });
    }

    /**
     * Schedule a dbt recompile after a write-back merge so the new/changed
     * fields land in the explores. Best-effort: the merge is irreversible, so a
     * scheduling failure is logged rather than thrown — a successful merge never
     * turns into an API error. Only git-connected projects re-clone on compile
     * and thus pick up the merged branch, so non-git projects are skipped.
     */
    async scheduleCompileAfterMerge(
        user: SessionUser,
        projectUuid: string,
        incremental: boolean,
    ): Promise<string | null> {
        try {
            const project = await this.projectModel.get(projectUuid);
            if (!isGitProjectType(project.dbtConnection)) {
                return null;
            }
            // skipPermissionCheck: the merge already passed the manage:SourceCode
            // guard, so this system-initiated recompile shouldn't fail for a user
            // who lacks the separate compile permission.
            const { jobUuid } =
                await this.projectService.scheduleCompileProject(
                    user,
                    projectUuid,
                    RequestMethod.BACKEND,
                    true,
                    false,
                    false,
                    undefined,
                    incremental,
                );
            this.logger.info(
                `Scheduled dbt compile (job ${jobUuid}) after writeback PR merge for project ${projectUuid}`,
            );
            return jobUuid;
        } catch (error) {
            this.logger.error(
                `Failed to schedule dbt compile after writeback PR merge for project ${projectUuid}: ${getErrorMessage(
                    error,
                )}`,
            );
            return null;
        }
    }

    /**
     * The single place writeback branches on the git host: map the dbt
     * connection type to its provider strategy. Everything downstream is
     * host-agnostic.
     */
    private getGitProvider(connectionType: DbtProjectType): GitProvider {
        if (connectionType === DbtProjectType.GITHUB) {
            return this.githubProvider;
        }
        if (connectionType === DbtProjectType.GITLAB) {
            return this.gitlabProvider;
        }
        if (connectionType === DbtProjectType.BITBUCKET) {
            return this.bitbucketProvider;
        }
        throw new WritebackGitNotConnectedError(
            null,
            `AI writeback requires a GitHub, GitLab or Bitbucket Cloud dbt connection, but this project uses "${connectionType}"`,
        );
    }

    /**
     * Resolve read-only access to the project's dbt repo — owner/repo/default
     * branch and an installation access token — for the repoShell virtual
     * filesystem. Reuses the same provider + installation resolution as
     * writeback but never creates a sandbox or clone. GitHub-only for now;
     * throws {@link WritebackGitNotConnectedError} for any other connection.
     */
    /**
     * Resolve the org's GitHub App installation for read-only source access,
     * gated by view:SourceCode. The dbt-independent core shared by
     * {@link getRepoReadAccess} (the dbt project repo) and
     * {@link getInstallationRepoReadAccess}: org check → view:SourceCode ability
     * gate → installation token. GitHub-only for now.
     */
    /**
     * Org membership + view:SourceCode gate shared by every read-only source
     * access path, independent of git provider. Returns the project (so callers
     * can branch on its dbt connection type) and the org uuid (narrowed here).
     */
    private async assertSourceCodeAccess({
        user,
        projectUuid,
    }: {
        user: SessionUser;
        projectUuid: string;
    }): Promise<{
        project: Awaited<ReturnType<ProjectModel['get']>>;
        organizationUuid: string;
    }> {
        if (!isUserWithOrg(user)) {
            throw new WritebackAccessError(
                'no_org',
                'User is not part of an organization',
            );
        }
        const project = await this.projectModel.get(projectUuid);
        // Reading repo source requires view:SourceCode (writeback requires the
        // stricter manage:SourceCode).
        if (
            !this.canViewSourceCode(user, project.organizationUuid, projectUuid)
        ) {
            throw new ForbiddenError(
                'You do not have permission to view this project source code',
            );
        }
        return { project, organizationUuid: user.organizationUuid };
    }

    private canViewSourceCode(
        user: SessionUser,
        organizationUuid: string,
        projectUuid: string,
    ): boolean {
        return this.createAuditedAbility(user).can(
            'view',
            subject('SourceCode', { organizationUuid, projectUuid }),
        );
    }

    /** Whether the repo read tools would pass their access checks. */
    async canReadSourceCode({
        user,
        projectUuid,
    }: {
        user: SessionUser;
        projectUuid: string;
    }): Promise<boolean> {
        if (!isUserWithOrg(user)) return false;
        const project = await this.projectModel.get(projectUuid);
        if (
            !this.canViewSourceCode(user, project.organizationUuid, projectUuid)
        ) {
            return false;
        }
        const installationsModel =
            project.dbtConnection.type === DbtProjectType.GITLAB
                ? this.gitlabAppInstallationsModel
                : this.githubAppInstallationsModel;
        try {
            const installationId = await installationsModel.findInstallationId(
                user.organizationUuid,
            );
            return installationId !== undefined;
        } catch (error) {
            this.logger.warn(
                `Failed to look up git installation for project ${projectUuid}: ${getErrorMessage(
                    error,
                )}`,
            );
            return false;
        }
    }

    private async resolveSourceCodeInstallation({
        user,
        projectUuid,
    }: {
        user: SessionUser;
        projectUuid: string;
    }): Promise<{
        installationId: string;
        token: string;
        project: Awaited<ReturnType<ProjectModel['get']>>;
    }> {
        const { project, organizationUuid } = await this.assertSourceCodeAccess(
            {
                user,
                projectUuid,
            },
        );
        const installation =
            await this.githubProvider.resolveInstallation(organizationUuid);
        if (installation.provider !== PullRequestProvider.GITHUB) {
            throw new WritebackGitNotConnectedError(
                PullRequestProvider.GITHUB,
                'GitHub App is not installed for this organization',
            );
        }
        return {
            installationId: installation.installationId,
            token: installation.token,
            project,
        };
    }

    async getRepoReadAccess({
        user,
        projectUuid,
    }: {
        user: SessionUser;
        projectUuid: string;
    }): Promise<RepoReadAccess> {
        const { project, organizationUuid } = await this.assertSourceCodeAccess(
            {
                user,
                projectUuid,
            },
        );
        const { dbtConnection } = project;

        // Scope the read-only VFS to the dbt project subdirectory so it can't
        // expose secrets/other files elsewhere in the repo. '.' (repo root)
        // means no scoping. Read the project's configured dbt branch so the
        // shell inspects the same source the Lightdash project compiles from.
        if (dbtConnection.type === DbtProjectType.GITHUB) {
            const installation =
                await this.githubProvider.resolveInstallation(organizationUuid);
            if (installation.provider !== PullRequestProvider.GITHUB) {
                throw new WritebackGitNotConnectedError(
                    PullRequestProvider.GITHUB,
                    'GitHub App is not installed for this organization',
                );
            }
            const connection = parseGithubConnection(dbtConnection);
            const branch =
                connection.branch ||
                (await getRepoDefaultBranch({
                    owner: connection.owner,
                    repo: connection.repo,
                    installationId: installation.installationId,
                }));
            return {
                provider: 'github',
                owner: connection.owner,
                repo: connection.repo,
                branch,
                token: installation.token,
                subPath: connection.projectSubPath,
            };
        }

        if (dbtConnection.type === DbtProjectType.GITLAB) {
            const installation =
                await this.gitlabProvider.resolveInstallation(organizationUuid);
            if (installation.provider !== PullRequestProvider.GITLAB) {
                throw new WritebackGitNotConnectedError(
                    PullRequestProvider.GITLAB,
                    'GitLab App is not installed for this organization',
                );
            }
            const connection = parseGitlabConnection(dbtConnection);
            assertSameHost(connection, installation);
            // parseGitlabConnection omits the branch; read it from the typed
            // connection (GitLab dbt config always carries a branch).
            return {
                provider: 'gitlab',
                owner: connection.owner,
                repo: connection.repo,
                branch: dbtConnection.branch,
                token: installation.token,
                hostDomain: connection.hostDomain,
                subPath: connection.projectSubPath,
            };
        }

        throw new WritebackGitNotConnectedError(
            this.getGitProvider(dbtConnection.type).provider,
            'Repository read access is currently only supported for GitHub and GitLab dbt connections',
        );
    }

    /**
     * Read-only repository access for agent discovery. The organization-wide
     * installation token is limited to this project's configured repository;
     * additional repositories require the linked user's own GitHub token.
     * `resolveRepoAccess` fails closed for anything outside that authorized set.
     */
    async getInstallationRepoReadAccess({
        user,
        projectUuid,
    }: {
        user: SessionUser;
        projectUuid: string;
    }): Promise<{
        installationId: string;
        installationToken: string;
        // The linked user's own GitHub token, if any — null when the
        // user-credentials feature is off or they haven't linked. Code search
        // is token-scoped, so the caller must search with this too or it misses
        // repos only the user (not the org installation) can reach.
        userToken: string | null;
        listRepos: () => Promise<
            {
                owner: string;
                repo: string;
                defaultBranch: string;
                private: boolean;
            }[]
        >;
        resolveRepoAccess: (
            owner: string,
            repo: string,
        ) => Promise<{ branch: string; token: string }>;
    }> {
        const {
            installationId,
            token: installationToken,
            project,
        } = await this.resolveSourceCodeInstallation({ user, projectUuid });
        const projectRepoKeys = await this.getConfiguredRepositoryKeys(
            projectUuid,
            project,
            DbtProjectType.GITHUB,
        );

        // The linked user's own GitHub token, if any, authorizes additional
        // repositories independently of the organization installation.
        const userToken = isUserWithOrg(user)
            ? await this.githubAppService.getValidUserToken(
                  user.userUuid,
                  user.organizationUuid,
              )
            : undefined;

        // Build the authorized set once per access object; listing and target
        // resolution must use the same authorization decision.
        let repoMapPromise: Promise<Map<string, SourceCodeRepoAccess>> | null =
            null;
        const loadRepoMap = () => {
            if (!repoMapPromise) {
                repoMapPromise = (async () => {
                    let userRepos: RepoListing[] = [];
                    if (userToken) {
                        try {
                            userRepos = await listReposAccessibleToUser({
                                token: userToken,
                            });
                        } catch (error) {
                            // Degrade to the project repository only; never widen
                            // a failed personal check to installation scope.
                            this.logger.warn(
                                `Failed to list user-accessible repos for source access: ${getErrorMessage(
                                    error,
                                )}`,
                            );
                        }
                    }
                    const orgRepos = await listReposAccessibleToInstallation({
                        installationId,
                    });
                    return mergeSourceCodeRepoAccess(
                        userRepos,
                        userToken,
                        orgRepos,
                        installationToken,
                        projectRepoKeys,
                    );
                })();
            }
            return repoMapPromise;
        };

        return {
            installationId,
            installationToken,
            userToken: userToken ?? null,
            listRepos: async () => {
                const map = await loadRepoMap();
                return [...map.values()].map(
                    ({ owner, repo, defaultBranch, private: isPrivate }) => ({
                        owner,
                        repo,
                        defaultBranch,
                        private: isPrivate,
                    }),
                );
            },
            resolveRepoAccess: async (owner, repo) => {
                const map = await loadRepoMap();
                const normalizedKey = `${owner}/${repo}`.toLowerCase();
                const entry = map.get(normalizedKey);
                if (entry) {
                    return { branch: entry.defaultBranch, token: entry.token };
                }
                throw new ForbiddenError(
                    'You do not have permission to access this repository',
                );
            },
        };
    }

    /**
     * GitLab analog of {@link getInstallationRepoReadAccess}, restricted to the
     * invoking project's configured repository because GitLab has no per-user
     * account linking. Only two-segment `namespace/project` paths fit the mount
     * model; deeper subgroups remain unsupported.
     */
    async getGitlabInstallationRepoReadAccess({
        user,
        projectUuid,
    }: {
        user: SessionUser;
        projectUuid: string;
    }): Promise<{
        token: string;
        hostDomain: string;
        listRepos: () => Promise<RepoListing[]>;
        resolveRepoAccess: (
            owner: string,
            repo: string,
        ) => Promise<{ branch: string; token: string }>;
    }> {
        const { project, organizationUuid } = await this.assertSourceCodeAccess(
            {
                user,
                projectUuid,
            },
        );
        if (project.dbtConnection.type !== DbtProjectType.GITLAB) {
            throw new WritebackGitNotConnectedError(
                PullRequestProvider.GITLAB,
                'Project is not connected to GitLab',
            );
        }
        const installation =
            await this.gitlabProvider.resolveInstallation(organizationUuid);
        if (installation.provider !== PullRequestProvider.GITLAB) {
            throw new WritebackGitNotConnectedError(
                PullRequestProvider.GITLAB,
                'GitLab App is not installed for this organization',
            );
        }
        const { token } = installation;
        const connection = parseGitlabConnection(project.dbtConnection);
        // The org app-install token only authenticates against the GitLab
        // instance it was issued by — never a dbt-connection host, which
        // project developers control (same guard as the writeback clone path).
        assertSameHost(connection, installation);
        const { hostDomain } = connection;
        // The GitLab client is split on host format: makeGitlabRequest-based
        // reads (createGitlabRepoSource) take a BARE domain and prepend https,
        // while getGitlabProjects takes a FULL instance URL.
        const instanceUrl = `https://${hostDomain}`;
        const projectRepoKeys = await this.getConfiguredRepositoryKeys(
            projectUuid,
            project,
            DbtProjectType.GITLAB,
        );

        // Build the repo map once and memoise it — listRepos and
        // resolveRepoAccess share it, so the GitLab listing happens at most once.
        let repoMapPromise: Promise<Map<string, RepoListing>> | null = null;
        const loadRepoMap = () => {
            if (!repoMapPromise) {
                repoMapPromise = (async () => {
                    const projects = await getGitlabProjects(
                        token,
                        instanceUrl,
                    );
                    const map = new Map<string, RepoListing>();
                    projects.forEach(
                        (p: {
                            pathWithNamespace: string;
                            defaultBranch: string | null;
                            visibility: string;
                        }) => {
                            // The agent reads via the API path (path_with_namespace),
                            // not the display name. Only two-segment paths fit the
                            // owner/repo mount model; a project with no default
                            // branch (empty repo) can't be read.
                            const segments = p.pathWithNamespace.split('/');
                            if (segments.length !== 2 || !p.defaultBranch)
                                return;
                            const [owner, repo] = segments;
                            if (
                                !projectRepoKeys.has(
                                    `${owner}/${repo}`.toLowerCase(),
                                )
                            ) {
                                return;
                            }
                            map.set(`${owner}/${repo}`, {
                                owner,
                                repo,
                                defaultBranch: p.defaultBranch,
                                private: p.visibility !== 'public',
                            });
                        },
                    );
                    return map;
                })();
            }
            return repoMapPromise;
        };

        return {
            token,
            hostDomain,
            listRepos: async () => [...(await loadRepoMap()).values()],
            resolveRepoAccess: async (owner, repo) => {
                const entry = (await loadRepoMap()).get(`${owner}/${repo}`);
                if (!entry) {
                    throw new NotFoundError(
                        `GitLab repository ${owner}/${repo} is not accessible to this project's GitLab installation`,
                    );
                }
                return { branch: entry.defaultBranch, token };
            },
        };
    }

    /**
     * List the project's source files for the chat input's `@`-mention file
     * picker. Reuses the same gated, GitHub-only read access as repoShell, and
     * returns paths relative to the dbt sub-folder — the same root the agent's
     * repoShell sees — so a mentioned path is one the agent can act on directly.
     * Capped so a huge monorepo can't return an unbounded payload; the client
     * fetches once and filters as the user types.
     */
    async listProjectFiles({
        user,
        projectUuid,
    }: {
        user: SessionUser;
        projectUuid: string;
    }): Promise<{ files: string[]; truncated: boolean }> {
        const MAX_FILES = 1000;
        const access = await this.getRepoReadAccess({ user, projectUuid });
        const { files, truncated } = await getRepoTree({
            owner: access.owner,
            repo: access.repo,
            branch: access.branch,
            token: access.token,
        });

        const scoped =
            access.subPath && access.subPath !== '.'
                ? files
                      .filter((f) => f.path.startsWith(`${access.subPath}/`))
                      .map((f) => f.path.slice(access.subPath.length + 1))
                : files.map((f) => f.path);

        // Shorter (shallower) paths first — dbt models the user is likely to
        // reference live near the top — then alphabetical for stability.
        const sorted = scoped.sort(
            (a, b) => a.length - b.length || a.localeCompare(b),
        );

        return {
            files: sorted.slice(0, MAX_FILES),
            truncated: truncated || sorted.length > MAX_FILES,
        };
    }

    /**
     * List the repositories the agent can read, for the chat input's
     * `@`-mention repository picker. Returns the same authorized repository set
     * the agent's VFS mounts: the project repository plus repositories reachable
     * through the linked user's own GitHub account.
     *
     */
    async listProjectRepositories({
        user,
        projectUuid,
    }: {
        user: SessionUser;
        projectUuid: string;
    }): Promise<GitRepo[]> {
        const { project } = await this.assertSourceCodeAccess({
            user,
            projectUuid,
        });
        const projectRepoKeys = await this.getConfiguredRepositoryKeys(
            projectUuid,
            project,
            project.dbtConnection.type === DbtProjectType.GITLAB
                ? DbtProjectType.GITLAB
                : DbtProjectType.GITHUB,
        );

        if (project.dbtConnection.type === DbtProjectType.GITLAB) {
            const access = await this.getGitlabInstallationRepoReadAccess({
                user,
                projectUuid,
            });
            const repos = await access.listRepos();
            return repos.map(({ owner, repo, defaultBranch }) => ({
                name: repo,
                ownerLogin: owner,
                fullName: `${owner}/${repo}`,
                defaultBranch,
                provider: 'gitlab',
            }));
        }

        const { installationId, token: installationToken } =
            await this.resolveSourceCodeInstallation({
                user,
                projectUuid,
            });
        const userToken = isUserWithOrg(user)
            ? await this.githubAppService.getValidUserToken(
                  user.userUuid,
                  user.organizationUuid,
              )
            : undefined;
        const installationRepos = await listReposAccessibleToInstallation({
            installationId,
        });
        let userRepos: {
            owner: string;
            repo: string;
            defaultBranch: string;
            private: boolean;
        }[] = [];
        if (userToken) {
            try {
                userRepos = await listReposAccessibleToUser({
                    token: userToken,
                });
            } catch (error) {
                this.logger.warn(
                    `AiWriteback: user repo listing failed in picker — limiting repositories to the current project: ${getErrorMessage(
                        error,
                    )}`,
                );
            }
        }

        const readableRepos = mergeSourceCodeRepoAccess(
            userRepos.map((repo) => ({ ...repo, private: repo.private })),
            userToken,
            installationRepos,
            installationToken,
            projectRepoKeys,
        );
        return [...readableRepos.values()].map(
            ({ owner, repo, defaultBranch }) => {
                const fullName = `${owner}/${repo}`;
                return {
                    name: repo,
                    ownerLogin: owner,
                    fullName,
                    defaultBranch,
                    provider: 'github',
                };
            },
        );
    }

    /**
     * The sandbox manager over the provider selected by `SANDBOX_PROVIDER`
     * (e2b | docker). Memoized — the feature talks only to the manager for
     * lifecycle and to the returned {@link SandboxHandle} for the data plane.
     * See docs/sandbox-runtime.md.
     */
    private getSandboxManager(): SandboxManager {
        if (!this.sandboxManager) {
            const { sandboxProvider } = this.lightdashConfig.appRuntime;
            if (sandboxProvider === 'gcp-cloud-run') {
                throw new MissingConfigError(
                    'AI writeback is not supported on the gcp-cloud-run sandbox provider yet (it needs its own gateway image)',
                );
            }
            this.sandboxManager = createSandboxManager({
                provider: sandboxProvider,
                e2bApiKey: this.lightdashConfig.appRuntime.e2bApiKey,
                dockerImage:
                    this.lightdashConfig.appRuntime
                        .sandboxAiWritebackDockerImage,
                lambdaMicroVm: {
                    ...this.lightdashConfig.appRuntime.lambdaMicroVm,
                    imageVersion:
                        this.lightdashConfig.appRuntime
                            .lambdaMicroVmAiWritebackImageVersion,
                },
                azureSandboxes:
                    sandboxProvider === 'azure-sandboxes'
                        ? this.getAzureSandboxesConfig()
                        : null,
                // AI writeback on Cloud Run needs its own gateway service (the
                // writeback toolchain image is baked into the gateway
                // deployment); unsupported until one exists — the factory
                // throws a clear config error if selected.
                gcpCloudRun: null,
                // Object-store snapshots are only for the backends with no
                // native pause (Docker, GCP Cloud Run); native-pause providers
                // (E2B, Lambda, Azure Sandboxes) never touch S3, so don't
                // construct a client.
                snapshotStore:
                    sandboxProvider === 'docker'
                        ? new S3SnapshotStore({
                              lightdashConfig: this.lightdashConfig,
                          })
                        : null,
                registryModel: this.sandboxRegistryModel,
                logger: this.logger,
            });
        }
        return this.sandboxManager;
    }

    private buildSandboxSpec(templateRef?: string): SandboxSpec {
        return {
            templateRef: templateRef ?? this.getSandboxTemplateRef(),
            timeoutMs: SANDBOX_TIMEOUT_MS,
            egress: {
                allow: [
                    ...anthropicClaudeCodeAllowedHosts(
                        this.lightdashConfig.ai.copilot.providers.anthropic
                            ?.baseUrl,
                    ),
                    'github.com',
                    'gitlab.com',
                    'bitbucket.org',
                    // `dbt deps`: the package index, then its tarball hosts.
                    'hub.getdbt.com',
                    'public.cdn.getdbt.com',
                    'codeload.github.com',
                ],
            },
        };
    }

    /**
     * Resolve the template/image ref the active provider launches from. E2B
     * composes the writeback `name:tag`; Docker uses the writeback-specific
     * local image (separate from the data-app image — different toolchain).
     */
    private getSandboxTemplateRef(): string {
        const { sandboxProvider } = this.lightdashConfig.appRuntime;
        if (sandboxProvider === 'docker') {
            return this.lightdashConfig.appRuntime
                .sandboxAiWritebackDockerImage;
        }
        if (sandboxProvider === 'lambda-microvm') {
            const imageArn =
                this.lightdashConfig.appRuntime
                    .lambdaMicroVmAiWritebackImageArn;
            if (!imageArn) {
                throw new MissingConfigError(
                    'Lambda MicroVM AI writeback image ARN is not configured (LAMBDA_MICROVM_AI_WRITEBACK_IMAGE_ARN)',
                );
            }
            return imageArn;
        }
        if (sandboxProvider === 'azure-sandboxes') {
            const diskImage =
                this.lightdashConfig.appRuntime
                    .azureSandboxesAiWritebackDiskImage;
            if (!diskImage) {
                throw new MissingConfigError(
                    'Azure AI writeback sandbox disk image is not configured (AZURE_SANDBOXES_AI_WRITEBACK_DISK_IMAGE)',
                );
            }
            return diskImage;
        }
        return resolveSandboxTemplateRef({
            name: this.lightdashConfig.appRuntime.e2bAiWritebackTemplateName,
            tag: this.lightdashConfig.appRuntime.e2bAiWritebackTemplateTag,
        });
    }

    /** Assemble the `azure-sandboxes` provider config for the AI writeback
     * pipeline (the writeback sandbox group + shared subscription/region settings). */
    private getAzureSandboxesConfig(): AzureSandboxesConfig {
        const {
            azureSandboxes,
            azureSandboxesAiWritebackGroup,
            sandboxIdleTimeoutMs,
        } = this.lightdashConfig.appRuntime;
        if (
            !azureSandboxes.subscriptionId ||
            !azureSandboxes.resourceGroup ||
            !azureSandboxesAiWritebackGroup
        ) {
            throw new MissingConfigError(
                'Azure Sandboxes is not configured (AZURE_SANDBOXES_SUBSCRIPTION_ID / AZURE_SANDBOXES_RESOURCE_GROUP / AZURE_SANDBOXES_AI_WRITEBACK_GROUP)',
            );
        }
        return {
            subscriptionId: azureSandboxes.subscriptionId,
            resourceGroup: azureSandboxes.resourceGroup,
            region: azureSandboxes.region,
            sandboxGroup: azureSandboxesAiWritebackGroup,
            apiVersion: azureSandboxes.apiVersion,
            tokenScope: azureSandboxes.tokenScope,
            resourceTier: azureSandboxes.resourceTier,
            autoSuspendIdleSeconds: Math.floor(sandboxIdleTimeoutMs / 1000),
        };
    }

    private getClaudeCodeEnv(): Record<string, string> {
        const { apiKey, baseUrl } = resolveSandboxAnthropicConfig(
            this.lightdashConfig,
        );
        return buildAnthropicClaudeCodeEnv(apiKey, baseUrl);
    }

    private static elapsed(start: number): number {
        return Math.round(performance.now() - start);
    }

    private static truncateEnd(text: string, maxLength: number): string {
        if (text.length <= maxLength) return text;
        return `...[truncated ${text.length - maxLength} chars]...${text.slice(-maxLength)}`;
    }

    private async createSandbox(
        organizationUuid: string,
        projectUuid: string,
        templateRef: string,
    ): Promise<{
        sandboxUuid: string;
        sandbox: SandboxHandle;
        durationMs: number;
    }> {
        const start = performance.now();
        const spec = this.buildSandboxSpec(templateRef);
        const { sandboxUuid, handle } = await this.getSandboxManager().acquire({
            spec,
            organizationUuid,
            projectUuid,
            workspace: WRITEBACK_WORKSPACE,
        });
        const durationMs = AiWritebackService.elapsed(start);
        this.logger.info('AI writeback sandbox created', {
            event: 'ai_writeback.sandbox.created',
            sandboxId: handle.sandboxId,
            sandboxUuid,
            projectUuid,
            template: spec.templateRef,
            durationMs,
        });
        this.prometheusMetrics?.observeAiWritebackSandboxCreateDuration(
            durationMs,
        );
        return { sandboxUuid, sandbox: handle, durationMs };
    }

    /**
     * End-of-turn suspend: snapshot the workspace and (on object-store
     * backends) destroy the container. Best-effort — a pause failure is logged
     * but never fails the run.
     */
    private async suspendSandbox(
        sandboxUuid: string,
        sandbox: SandboxHandle,
        projectUuid: string,
    ): Promise<void> {
        try {
            const start = performance.now();
            await this.getSandboxManager().suspend({
                sandboxUuid,
                handle: sandbox,
                workspace: WRITEBACK_WORKSPACE,
            });
            const durationMs = AiWritebackService.elapsed(start);
            this.logger.info('AI writeback sandbox suspended', {
                event: 'ai_writeback.sandbox.lifecycle',
                action: 'paused',
                sandboxId: sandbox.sandboxId,
                sandboxUuid,
                projectUuid,
                durationMs,
            });
        } catch (error) {
            this.logger.warn('AI writeback failed to suspend sandbox', {
                event: 'ai_writeback.sandbox.pause_failed',
                sandboxId: sandbox.sandboxId,
                sandboxUuid,
                projectUuid,
                errorMessage: getErrorMessage(error),
            });
        }
    }

    private async resumeSandbox(
        sandboxUuid: string,
        projectUuid: string,
        templateRef?: string,
    ): Promise<{ sandbox: SandboxHandle; durationMs: number }> {
        const start = performance.now();
        const sandbox = await this.getSandboxManager().resume({
            sandboxUuid,
            spec: this.buildSandboxSpec(templateRef),
        });
        const durationMs = AiWritebackService.elapsed(start);
        this.logger.info('AI writeback sandbox resumed', {
            event: 'ai_writeback.sandbox.lifecycle',
            action: 'resumed',
            sandboxId: sandbox.sandboxId,
            sandboxUuid,
            projectUuid,
            durationMs,
        });
        this.prometheusMetrics?.observeAiWritebackSandboxCreateDuration(
            durationMs,
        );
        return { sandbox, durationMs };
    }

    /** Read a file the agent may or may not have written; null if absent. */
    private static async readFileOrNull(
        sandbox: SandboxHandle,
        path: string,
    ): Promise<string | null> {
        try {
            return await sandbox.files.read(path);
        } catch {
            return null;
        }
    }

    /**
     * Resolve a PR-metadata value (title/description) the agent was asked to
     * leave in /tmp. The agent has been observed writing these into the repo
     * root instead, which (a) makes the host fall back to a generic title/body
     * and (b) lets `git add --all` sweep the scratch file into the PR. So we
     * also accept a repo-root copy as a fallback, and ALWAYS delete that copy
     * so it can never reach the commit. Returns `fallback` if neither source
     * has content. Logs which source won so the leak fix is provable from the
     * logs alone (tmp = agent wrote correctly; repo = fallback recovered it and
     * the stray file was scrubbed; default = agent wrote nothing usable).
     */
    private async resolvePrMetadata(
        sandbox: SandboxHandle,
        tmpPath: string,
        fallback: string,
    ): Promise<string> {
        const fileName = tmpPath.split('/').pop() ?? '';
        const repoPath = `${CWD}/${fileName}`;
        const [fromTmp, fromRepo] = await Promise.all([
            AiWritebackService.readFileOrNull(sandbox, tmpPath),
            AiWritebackService.readFileOrNull(sandbox, repoPath),
        ]);
        if (fromRepo !== null) {
            await sandbox.files.remove(repoPath).catch(() => {});
        }
        const { source, value } = resolvePrMetadataValue({
            fromTmp,
            fromRepo,
            fallback,
        });
        this.logger.info(
            `AiWriteback: resolved PR metadata '${fileName}' from ${source}` +
                `${
                    source === 'repo-fallback'
                        ? ' (scrubbed stray repo copy so it cannot be committed)'
                        : ''
                } (sandboxId=${sandbox.sandboxId})`,
        );
        return value;
    }

    /**
     * Synchronously run a writeback turn through the Claude Code CLI and a
     * PR against the project's GitHub repo.
     *
     * - **One-shot** (no `aiThreadUuid`): create a fresh sandbox, clone, run
     *   the agent, open a PR if there are changes, then kill the sandbox.
     * - **First conversational turn** (`aiThreadUuid` provided, no row): same
     *   as one-shot, but if a PR is opened the sandbox is paused (rather than
     *   killed) and an `ai_writeback_thread` row is recorded for resume.
     * - **Follow-up turn** (`aiThreadUuid` matches an existing row): resume
     *   the stored sandbox (repo + branch already checked out, prior Claude
     *   session preserved), run the agent with `--continue`, push to the same
     *   branch (updates the existing PR), pause the sandbox again.
     */
    async run(
        args: AiWritebackRunArgs,
        assertPublishAllowed: (() => Promise<void>) | null = null,
    ): Promise<AiWritebackRunResult> {
        await this.assertWritebackProviderSupported(
            args.user.organizationUuid,
            args.projectUuid,
        );
        return this.runCodingAgent(
            args,
            this.dbtWritebackConfig(),
            assertPublishAllowed,
        );
    }

    /** In Studio, the thread's open pull request that no sandbox made, such as one a script opened; null when there is none to continue. */
    private async findThreadPullRequestToContinue({
        continues,
        startNewPullRequest,
        aiThreadUuid,
        adopt,
    }: {
        continues: boolean;
        startNewPullRequest: boolean;
        aiThreadUuid: string | null;
        adopt: (prUrl: string) => Promise<AdoptedPullRequest>;
    }): Promise<AdoptedPullRequest | null> {
        if (!continues || startNewPullRequest || !aiThreadUuid) return null;
        const threadPrUrl =
            await this.aiWritebackRunModel.findLatestPrUrlByThread(
                aiThreadUuid,
            );
        if (!threadPrUrl) return null;
        try {
            return await adopt(threadPrUrl);
        } catch (error) {
            // Merged, closed or in another repository: this turn opens a new one. Anything else fails the run.
            if (!(error instanceof ParameterError)) throw error;
            this.logger.info(
                `AiWriteback: not continuing the thread's pull request: ${getErrorMessage(error)}`,
            );
            return null;
        }
    }

    /** The project's files as Studio shows them: a change's pull request, finished ones at their last commit, or the branch the project deploys from. */
    async openStudioCheckout(
        user: SessionUser,
        projectUuid: string,
        prUrl: string | null,
    ): Promise<{ checkout: ApiCheckout; root: string }> {
        await this.assertWritebackProviderSupported(
            user.organizationUuid,
            projectUuid,
        );
        const prepared = await this.prepareTurn({
            user,
            projectUuid,
            prompt: '',
            aiThreadUuid: undefined,
            dbtSourceUuid: undefined,
            prUrl: null,
            startNewPullRequest: true,
        });
        if (
            prepared.kind !== 'run' ||
            prepared.turn.provider !== this.githubProvider
        ) {
            throw new ParameterError(
                'Only a project in a GitHub repository can show its files here.',
            );
        }
        const { gitConnection: connection } = prepared.turn;
        const installation = await this.githubProvider.resolveInstallation(
            prepared.turn.organizationUuid,
            { user, connection },
        );
        const checkout = await this.githubProvider.openApiCheckout({
            connection,
            installation,
            prUrl,
            access: 'read',
        });
        return {
            checkout,
            root:
                connection.projectSubPath === '.'
                    ? ''
                    : `${connection.projectSubPath}/`,
        };
    }

    /** Where a model's YAML and SQL live, from the project's compiled explores. */
    private async findModelFiles(
        projectUuid: string,
        name: string,
    ): Promise<{ yml: string | null; sql: string | null } | null> {
        const explore = await this.projectModel.findExploreByTableName(
            projectUuid,
            name,
        );
        const table =
            explore && !isExploreError(explore)
                ? explore.tables[explore.baseTable]
                : undefined;
        return table
            ? { yml: table.ymlPath ?? null, sql: table.sqlPath ?? null }
            : null;
    }

    /** Runs a read-only script over the files of this chat's pull request, or what is published when it has none. */
    async readWithScript(
        args: { user: SessionUser; projectUuid: string; aiThreadUuid: string },
        script: string,
        libraries: CodeModeLibraries = {},
    ): Promise<ScriptRead> {
        const { user, projectUuid, aiThreadUuid } = args;
        const prUrl =
            await this.aiWritebackRunModel.findLatestPrUrlByThread(
                aiThreadUuid,
            );
        const open = (url: string | null) =>
            this.openStudioCheckout(user, projectUuid, url);
        // A merged or closed pull request has no branch left to read.
        const { checkout, root } = await (
            prUrl ? open(prUrl) : open(null)
        ).catch((error: unknown) => {
            if (prUrl && error instanceof ParameterError) return open(null);
            throw error;
        });
        const startedAt = performance.now();
        const libraryCalls: string[] = [];
        const traced = Object.fromEntries(
            Object.entries(libraries).map(([lib, fns]) => [
                lib,
                Object.fromEntries(
                    Object.entries(fns).map(([fn, entry]) => [
                        fn,
                        {
                            ...entry,
                            run: (input: unknown) => {
                                libraryCalls.push(`${lib}.${fn}`);
                                return entry.run(input);
                            },
                        },
                    ]),
                ),
            ]),
        );
        let listing: Promise<string[]> | null = null;
        const ran = await runCodeMode(
            script,
            {
                list: () => {
                    listing ??= checkout
                        .listFiles()
                        .then((paths) =>
                            paths
                                .filter((path) => path.startsWith(root))
                                .map((path) => path.slice(root.length)),
                        );
                    return listing;
                },
                read: (path) => checkout.readFile(`${root}${path}`),
                findModel: (name) => this.findModelFiles(projectUuid, name),
                validateYaml: () => null,
            },
            { timeoutMs: 60_000, libraries: traced },
        );
        const error =
            ran.error ??
            (ran.edits.length > 0
                ? 'read cannot change files, so nothing was saved. Save the change with write.'
                : null);
        this.logger.info('AI writeback read script ran', {
            event: 'ai_writeback.script.read',
            projectUuid,
            onPullRequest: checkout.prUrl !== null,
            ok: error === null,
            logLines: ran.logs.length,
            libraryCalls,
            durationMs: Math.round(performance.now() - startedAt),
        });
        return {
            branch: checkout.branch,
            onPullRequest: checkout.prUrl !== null,
            logs: ran.logs,
            error,
        };
    }

    /** The branch of an open pull request in the project's own repository, read as the app. */
    async findPullRequestBranch(
        organizationUuid: string,
        projectUuid: string,
        prUrl: string,
    ): Promise<string> {
        const { dbtConnection } = await this.projectModel.get(projectUuid);
        const provider = this.getGitProvider(dbtConnection.type);
        const connection = provider.resolveConnection(dbtConnection, {
            projectUuid,
            projectDbtSourceUuid: null,
        });
        const installation =
            await provider.resolveInstallation(organizationUuid);
        const { headRef } = await provider.adoptPullRequest({
            prUrl,
            connection,
            installation,
        });
        return headRef;
    }

    /**
     * Makes a change with a script, read and committed through the GitHub API
     * with no sandbox. Null when the target needs the sandbox: not GitHub, a
     * sandbox-bound thread saving outside its own pull request, or a dbt source still to be chosen.
     */
    async saveWithScript(
        args: AiWritebackRunArgs,
        script: string,
        {
            dryRun,
            assertPublishAllowed,
            checkDbt,
            expectedSource = null,
        }: {
            expectedSource?: { path: string; revision: string | null } | null;
            dryRun: boolean;
            assertPublishAllowed: (() => Promise<void>) | null;
            /** Compiles a dbt change before it is committed; a change it cannot check, or null, commits without compiling. */
            checkDbt:
                | ((change: DbtScriptChange) => Promise<DbtScriptCheck>)
                | null;
        },
    ): Promise<ScriptSave | null> {
        const { user, projectUuid, aiWritebackRunUuid } = args;
        await this.assertWritebackProviderSupported(
            user.organizationUuid,
            projectUuid,
        );
        const prepared = await this.prepareTurn({
            user,
            projectUuid,
            prompt: args.prompt,
            aiThreadUuid: args.aiThreadUuid,
            dbtSourceUuid: args.dbtSourceUuid,
            prUrl: args.prUrl,
            startNewPullRequest: args.startNewPullRequest,
            continuesThreadPullRequest: args.continuesThreadPullRequest,
        });
        const fallBack = (
            reason: 'not_runnable' | 'not_github' | 'agent_pull_request',
        ) => {
            this.logger.info('AI writeback script fell back to the sandbox', {
                event: 'ai_writeback.script.fallback',
                projectUuid,
                aiThreadUuid: args.aiThreadUuid ?? null,
                dryRun,
                reason,
            });
            return null;
        };
        if (prepared.kind !== 'run') return fallBack('not_runnable');
        const { turn } = prepared;
        if (turn.provider !== this.githubProvider)
            return fallBack('not_github');
        // A change the agent opened takes hand saves on its own pull request; its next turn syncs them in.
        if (
            turn.existingRow &&
            (!args.prUrl || args.prUrl !== turn.existingRow.pr_url)
        ) {
            return fallBack('agent_pull_request');
        }
        const setStage = (stage: AiWritebackFailureStage) => {
            if (dryRun || !aiWritebackRunUuid) return;
            this.aiWritebackRunModel
                .updateStageIfInProgress(aiWritebackRunUuid, stage)
                .catch((error: unknown) => {
                    this.logger.warn(
                        `AiWriteback: failed to persist run stage: ${getErrorMessage(error)}`,
                    );
                });
        };
        const startedAt = performance.now();
        const timings = startStepTimings();
        let outcome: 'saved' | 'checked' | 'script_failed' | 'error' = 'error';
        let stage: AiWritebackFailureStage = 'clone';
        try {
            setStage('clone');
            const { gitConnection: connection } = turn;
            const installation = await this.githubProvider.resolveInstallation(
                turn.organizationUuid,
                { user, connection },
            );
            const open = (prUrl: string | null) =>
                this.githubProvider.openApiCheckout({
                    connection,
                    installation,
                    prUrl,
                    access: 'write',
                });
            let checkout: ApiCheckout;
            if (args.prUrl) {
                checkout = await open(args.prUrl);
            } else {
                const threadPrUrl =
                    !args.startNewPullRequest && args.aiThreadUuid
                        ? await this.aiWritebackRunModel.findLatestPrUrlByThread(
                              args.aiThreadUuid,
                          )
                        : null;
                // The thread's last pull request is continued while it is still open in this repository.
                checkout = await (
                    threadPrUrl ? open(threadPrUrl) : open(null)
                ).catch((error: unknown) => {
                    if (threadPrUrl && error instanceof ParameterError) {
                        return open(null);
                    }
                    throw error;
                });
            }

            // The connection holds a normalized sub-path, '.' for the repository root.
            const root =
                connection.projectSubPath === '.'
                    ? ''
                    : `${connection.projectSubPath}/`;
            if (expectedSource !== null) {
                const current = await checkout.readFile(
                    `${root}${expectedSource.path}`,
                );
                const revision =
                    current === null ? null : sourceRevision(current);
                if (revision !== expectedSource.revision) {
                    throw new ParameterError(
                        'This file changed since you opened it. Reload it to see the latest version, then make your edit again.',
                    );
                }
            }
            let listing: Promise<string[]> | null = null;
            const isNative =
                connection.provider === PullRequestProvider.GITHUB &&
                connection.semanticLayer === 'lightdash';
            const touchedTables = new Map<string, string>();
            const repo: CodeModeRepo = {
                list: () => {
                    listing ??= checkout
                        .listFiles()
                        .then((paths) =>
                            paths
                                .filter((path) => path.startsWith(root))
                                .map((path) => path.slice(root.length)),
                        );
                    return listing;
                },
                read: (path) => checkout.readFile(`${root}${path}`),
                findModel: async (name) => {
                    const found = await this.findModelFiles(projectUuid, name);
                    if (!found) return null;
                    [found.yml, found.sql].forEach((path) => {
                        if (path) touchedTables.set(path, name);
                    });
                    return found;
                },
                validateYaml: (path, text) =>
                    validateSemanticLayerYaml(path, text, {
                        isNative,
                        dbtVersion: turn.dbtVersion,
                    }),
            };

            timings.mark('checkout');
            stage = 'agent';
            setStage('agent');
            const ran = await runCodeMode(script, repo, { timeoutMs: 20000 });
            timings.mark('script');
            const denied = findDeniedCommitPaths(
                ran.edits.map(({ path }) => `${root}${path}`),
            );
            const error =
                ran.error ??
                (denied.length > 0
                    ? `These files may not be changed: ${denied.join(', ')}`
                    : null) ??
                (ran.edits.length === 0
                    ? 'The script changed no files.'
                    : null);
            this.logger.info('AI writeback script ran', {
                event: 'ai_writeback.script.ran',
                projectUuid,
                dryRun,
                ok: error === null,
                files: ran.edits.length,
                durationMs: Math.round(performance.now() - startedAt),
            });
            if (error !== null) {
                outcome = 'script_failed';
                return { status: 'script_failed', error, logs: ran.logs };
            }
            let check: DbtScriptCheck | null = null;
            if (checkDbt && !isNative) {
                const repoPaths = (paths: string[] | null) =>
                    paths === null
                        ? null
                        : paths
                              .filter((path) => path.startsWith(root))
                              .map((path) => path.slice(root.length));
                check = await checkDbt({
                    edits: new Map(
                        ran.edits.map(({ path, after }) => [path, after]),
                    ),
                    readHead: (path) => checkout.readFile(`${root}${path}`),
                    readAt: (path, commitSha) =>
                        checkout.readFileAt(`${root}${path}`, commitSha),
                    listChangedSince: async (commitSha) =>
                        repoPaths(
                            await checkout.listFilesChangedSince(commitSha),
                        ),
                    headCommitSha:
                        checkout.prUrl === null ? checkout.headSha : null,
                });
                timings.mark('check');
                this.logger.info('AI writeback script checked', {
                    event: 'ai_writeback.script.checked',
                    projectUuid,
                    dryRun,
                    status: check.status,
                    ...(check.status === 'unsupported'
                        ? { reason: check.reason }
                        : {}),
                    durationMs: Math.round(performance.now() - startedAt),
                });
                // Only dbt can check this change, so it is committed unchecked and the branch compile checks it.
                if (check.status === 'failed') {
                    outcome = 'script_failed';
                    return {
                        status: 'script_failed',
                        error: check.error,
                        logs: ran.logs,
                    };
                }
            }
            if (dryRun) {
                outcome = 'checked';
                return { status: 'checked', diffs: unifiedDiffs(ran.edits) };
            }

            // A policy that denies deleting files holds here as on the sandbox path.
            if (
                ran.edits.some(({ after }) => after === null) &&
                args.agentPermissionsApply &&
                (await this.agentPermissionService.isRestricted(
                    turn.organizationUuid,
                ))
            ) {
                await this.agentPermissionService.assertOperation({
                    account: fromSession(user),
                    organizationUuid: turn.organizationUuid,
                    projectUuid,
                    kind: 'tool_effect',
                    key: 'editRepo.delete_file',
                    surface:
                        agentExecutionContext.getStore()?.surface ??
                        AiWritebackService.getAgentSurface(args.source),
                });
            }

            if (aiWritebackRunUuid) {
                const claimed =
                    await this.aiWritebackRunModel.claimForFinalize(
                        aiWritebackRunUuid,
                    );
                if (!claimed) {
                    const liveRow =
                        await this.aiWritebackRunModel.findByUuid(
                            aiWritebackRunUuid,
                        );
                    throw new WritebackRunAbortedError(
                        liveRow?.status ?? 'cancelled',
                    );
                }
            }
            stage = 'commit';
            const title = AiWritebackService.truncateEnd(
                args.prompt.split('\n')[0].trim(),
                72,
            );
            const lockKey = turn.existingRow
                ? workstreamLockKey(
                      args.aiThreadUuid,
                      turn,
                      `${connection.owner}/${connection.repo}`,
                  )
                : null;
            const lock = lockKey
                ? await this.aiWritebackThreadModel.acquireWorkstreamLock(
                      lockKey,
                  )
                : null;
            if (lockKey && !lock) {
                throw new ParameterError(
                    'The agent is editing this change right now. Save again once it finishes.',
                );
            }
            const committed = await this.githubProvider
                .commitApiChanges({
                    connection,
                    installation,
                    user,
                    checkout,
                    title,
                    description: args.prompt,
                    fileChanges: {
                        additions: ran.edits.flatMap(({ path, after }) =>
                            after === null
                                ? []
                                : [
                                      {
                                          path: `${root}${path}`,
                                          contents:
                                              Buffer.from(after).toString(
                                                  'base64',
                                              ),
                                      },
                                  ],
                        ),
                        deletions: ran.edits.flatMap(({ path, after }) =>
                            after === null ? [{ path: `${root}${path}` }] : [],
                        ),
                    },
                    setStage: (next) => {
                        stage = next;
                        setStage(next);
                    },
                    assertPublishAllowed,
                })
                .finally(() => lock?.release());
            if (committed.prCreated) {
                await this.pullRequestsModel.findOrCreate({
                    organizationUuid: turn.organizationUuid,
                    projectUuid,
                    createdByUserUuid: user.userUuid,
                    provider: PullRequestProvider.GITHUB,
                    source: PullRequestSource.AI_AGENT,
                    owner: connection.owner,
                    repo: connection.repo,
                    prNumber: parsePullNumber(committed.prUrl),
                    prUrl: committed.prUrl,
                    summary: null,
                });
            }
            if (aiWritebackRunUuid) {
                await this.aiWritebackRunModel.markReady(aiWritebackRunUuid, {
                    branchName: null,
                    prUrl: committed.prUrl,
                });
            }
            timings.mark('commit');
            const diff = ran.edits.map(({ before, after }) =>
                diffLineCounts(before, after),
            );
            outcome = 'saved';
            return {
                status: 'saved',
                changedModels:
                    check?.status === 'passed'
                        ? check.changedModels
                        : [
                              ...new Set(
                                  ran.edits.flatMap(({ path }) => {
                                      const table = touchedTables.get(path);
                                      return table ? [table] : [];
                                  }),
                              ),
                          ],
                explores: check?.status === 'passed' ? check.explores : null,
                checked: check?.status !== 'unsupported',
                result: {
                    output: [
                        ...ran.logs,
                        ...(check?.status === 'unsupported'
                            ? [
                                  `Not checked before saving (${check.reason}). dbt compiles the branch next, and Studio shows any error.`,
                              ]
                            : []),
                    ].join('\n'),
                    exitCode: 0,
                    prUrl: committed.prUrl,
                    prAction: committed.prCreated ? 'opened' : 'updated',
                    commitSha: committed.commitSha,
                    additions: diff.reduce((sum, d) => sum + d.additions, 0),
                    deletions: diff.reduce((sum, d) => sum + d.deletions, 0),
                    projectName: turn.projectName,
                    repository: `${connection.owner}/${connection.repo}`,
                    steps: ran.edits.map(({ path }) => ({
                        kind: 'edit' as const,
                        label: path.split('/').pop() ?? path,
                    })),
                    dbtSourceUuid: turn.projectDbtSourceUuid,
                },
            };
        } catch (error) {
            this.logger.warn('AI writeback script save failed', {
                event: 'ai_writeback.script.failed',
                projectUuid,
                stage,
                errorName: error instanceof Error ? error.name : typeof error,
            });
            if (!dryRun && aiWritebackRunUuid) {
                await this.aiWritebackRunModel
                    .markError(
                        aiWritebackRunUuid,
                        AiWritebackService.truncateEnd(
                            getErrorMessage(error),
                            4000,
                        ),
                    )
                    .catch(() => false);
            }
            throw error;
        } finally {
            this.logger.info('AI writeback script timed', {
                event: 'ai_writeback.script.timed',
                projectUuid,
                aiThreadUuid: args.aiThreadUuid ?? null,
                dryRun,
                outcome,
                stage,
                ...timings.summary(),
            });
        }
    }

    async createPendingRun(args: {
        user: SessionUser;
        projectUuid: string;
        aiThreadUuid: string | undefined;
        source: AiWritebackSource;
        // The chat tool call this run fulfils, so a stuck-run sweep can un-stick
        // its card and not only the run row. Null for non-chat callers.
        promptUuid: string | null;
        toolCallId: string | null;
    }): Promise<{ aiWritebackRunUuid: string }> {
        if (!isUserWithOrg(args.user)) {
            throw new WritebackAccessError(
                'no_org',
                'User is not part of an organization',
            );
        }
        const project = await this.projectModel.get(args.projectUuid);
        await this.assertCanManageSourceCode(
            args.user,
            project,
            args.projectUuid,
        );
        const runRow = await this.aiWritebackRunModel.create({
            organizationUuid: args.user.organizationUuid,
            projectUuid: args.projectUuid,
            aiThreadUuid: args.aiThreadUuid ?? null,
            createdByUserUuid: args.user.userUuid,
            source: args.source,
            promptUuid: args.promptUuid,
            toolCallId: args.toolCallId,
        });
        await logAgentContentWrite({
            model: this.agentActionLogModel,
            agentIdentity: getContentWriteAgentIdentity({
                userUuid: args.user.userUuid,
                organizationUuid: args.user.organizationUuid,
            }),
            projectUuid: args.projectUuid,
            objectType: 'ai_writeback_run',
            objectUuid: runRow.ai_writeback_run_uuid,
            versionUuid: null,
            action: 'enqueue',
        });
        return { aiWritebackRunUuid: runRow.ai_writeback_run_uuid };
    }

    async enqueueWriteback(
        args: Omit<AiWritebackRunArgs, 'onProgress' | 'aiWritebackRunUuid'> & {
            agentIdentityEnabled?: boolean;
        },
    ): Promise<{
        aiWritebackRunUuid: string;
        createdAt: Date;
        updatedAt: Date;
    }> {
        const { user, projectUuid, aiThreadUuid, source } = args;
        await this.assertWritebackProviderSupported(
            user.organizationUuid,
            projectUuid,
        );
        if (!isUserWithOrg(user)) {
            throw new WritebackAccessError(
                'no_org',
                'User is not part of an organization',
            );
        }
        const project = await this.projectModel.get(projectUuid);
        await this.assertCanManageSourceCode(user, project, projectUuid);
        const runRow = await this.aiWritebackRunModel.create({
            organizationUuid: user.organizationUuid,
            projectUuid,
            aiThreadUuid: aiThreadUuid ?? null,
            createdByUserUuid: user.userUuid,
            source,
            promptUuid: null,
            toolCallId: null,
        });
        await logAgentContentWrite({
            model: this.agentActionLogModel,
            agentIdentity: getContentWriteAgentIdentity({
                userUuid: user.userUuid,
                organizationUuid: user.organizationUuid,
            }),
            projectUuid,
            objectType: 'ai_writeback_run',
            objectUuid: runRow.ai_writeback_run_uuid,
            versionUuid: null,
            action: 'enqueue',
        });
        await this.schedulerClient.aiWritebackPipeline({
            ...(args.agentIdentityEnabled
                ? {
                      agentWork: {
                          userUuid: user.userUuid,
                          organizationUuid: user.organizationUuid,
                          projectUuid,
                      },
                  }
                : {}),
            aiWritebackRunUuid: runRow.ai_writeback_run_uuid,
            organizationUuid: user.organizationUuid,
            projectUuid,
            userUuid: user.userUuid,
            prompt: args.prompt,
            aiThreadUuid: args.aiThreadUuid,
            dbtSourceUuid: args.dbtSourceUuid,
            prUrl: args.prUrl,
            startNewPullRequest: args.startNewPullRequest,
            agentPermissionsApply: args.agentPermissionsApply,
            source,
        });
        return {
            aiWritebackRunUuid: runRow.ai_writeback_run_uuid,
            createdAt: runRow.created_at,
            updatedAt: runRow.updated_at,
        };
    }

    async runPipeline(payload: AiWritebackPipelineJobPayload): Promise<void> {
        const agentWork = parseAgentWorkMarker(payload);
        const { aiWritebackRunUuid, organizationUuid, userUuid } = payload;
        if (agentWork.status === 'malformed') {
            await this.markRunError(
                aiWritebackRunUuid,
                WRITEBACK_AGENT_ACCESS_REFUSED_MESSAGE,
            );
            return;
        }
        const deliveryGuard =
            agentWork.status === 'absent'
                ? null
                : createWritebackAgentDeliveryGuard(
                      {
                          userModel: this.userModel,
                          agentPermissionService: this.agentPermissionService,
                          agentActionLogModel: this.agentActionLogModel,
                      },
                      agentWork,
                      {
                          surface: AiWritebackService.getAgentSurface(
                              payload.source,
                          ),
                          operation: {
                              kind: 'mcp_tool',
                              key: 'run_ai_writeback',
                          },
                          agentPermissionsApply:
                              resolveWritebackAgentPermissionsApply(payload),
                      },
                  );
        const runRow =
            await this.aiWritebackRunModel.findByUuid(aiWritebackRunUuid);
        if (!runRow || !isAiWritebackRunInProgress(runRow.status)) {
            this.logger.info(
                `AiWriteback: pipeline skipped — run ${aiWritebackRunUuid} is ${
                    runRow?.status ?? 'missing'
                }`,
            );
            return;
        }
        let userLoaded = false;
        try {
            if (deliveryGuard) await deliveryGuard.assert();
            const user = await this.userModel.findSessionUserAndOrgByUuid(
                userUuid,
                organizationUuid,
            );
            userLoaded = true;
            const args: AiWritebackRunArgs = {
                user,
                projectUuid: payload.projectUuid,
                prompt: payload.prompt,
                aiThreadUuid: payload.aiThreadUuid,
                dbtSourceUuid: payload.dbtSourceUuid,
                prUrl: payload.prUrl,
                startNewPullRequest: payload.startNewPullRequest,
                source: payload.source,
                agentPermissionsApply:
                    resolveWritebackAgentPermissionsApply(payload),
                aiWritebackRunUuid,
            };
            if (deliveryGuard) {
                await this.run(args, deliveryGuard.assert);
            } else {
                await this.run(args);
            }
        } catch (error) {
            if (deliveryGuard) {
                let accessError: WritebackAgentAccessError | null = null;
                if (error instanceof WritebackAgentAccessError)
                    accessError = error;
                else if (!userLoaded)
                    accessError = new WritebackAgentAccessError(error);
                if (accessError) {
                    await this.markRunError(
                        aiWritebackRunUuid,
                        accessError.message,
                    );
                    if (accessError.isRefusal) return;
                    if (!userLoaded)
                        Sentry.captureException(accessError.originalError);
                    throw accessError;
                }
            }
            if (!userLoaded) throw error;
            // A mid-run abort of an already-terminal run is expected after
            // tasks/cancel — swallow it so the scheduler job doesn't retry
            // or report a failure for a deliberate cancellation.
            if (error instanceof WritebackRunAbortedError) {
                this.logger.info(
                    `AiWriteback: pipeline aborted — run ${aiWritebackRunUuid} is ${error.runStatus}`,
                );
                return;
            }
            throw error;
        }
    }

    async markRunError(
        aiWritebackRunUuid: string,
        message: string,
    ): Promise<boolean> {
        return this.aiWritebackRunModel.markError(aiWritebackRunUuid, message);
    }

    /** Fails a run its worker is shutting down on, with the same words the sweep uses. */
    async markRunInterrupted(aiWritebackRunUuid: string): Promise<boolean> {
        return this.aiWritebackRunModel.markError(
            aiWritebackRunUuid,
            STALE_RUN_ERROR_MESSAGE,
        );
    }

    /**
     * Out-of-band recovery for runs orphaned by a dead worker: mark every
     * run stuck non-terminal past the stale threshold as errored, and return
     * their chat-tool-call linkage so the caller can also fail the chat card
     * (which reflects the tool-result row, not the run row). In-process
     * failures and the job timeout already finalize their own runs; this only
     * catches the case where neither could run because the process itself died.
     */
    async sweepStaleRuns(): Promise<
        Array<{
            aiWritebackRunUuid: string;
            promptUuid: string | null;
            toolCallId: string | null;
        }>
    > {
        const swept = await this.aiWritebackRunModel.markStaleRunsAsError(
            STALE_RUN_THRESHOLD_MINUTES,
            STALE_RUN_ERROR_MESSAGE,
        );
        if (swept.length > 0) {
            this.logger.warn(
                `AiWriteback: swept ${swept.length} stale run(s) stuck non-terminal for over ${STALE_RUN_THRESHOLD_MINUTES}m (worker likely died mid-run)`,
            );
        }
        return swept.map((row) => ({
            aiWritebackRunUuid: row.ai_writeback_run_uuid,
            promptUuid: row.prompt_uuid,
            toolCallId: row.tool_call_id,
        }));
    }

    /**
     * Fetches a run row after enforcing org membership and source-code access
     * for the caller. Shared by the status/snapshot/cancel entry points so the
     * auth checks live in one place.
     */
    private async getAuthorizedRun(
        user: SessionUser,
        aiWritebackRunUuid: string,
    ): Promise<{
        runRow: DbAiWritebackRun;
        project: Awaited<ReturnType<ProjectModel['get']>>;
    }> {
        const runRow =
            await this.aiWritebackRunModel.findByUuid(aiWritebackRunUuid);
        if (!runRow) {
            throw new NotFoundError(
                `Writeback run ${aiWritebackRunUuid} not found`,
            );
        }
        if (
            !isUserWithOrg(user) ||
            runRow.organization_uuid !== user.organizationUuid
        ) {
            throw new ForbiddenError();
        }
        const { project } = await this.assertSourceCodeAccess({
            user,
            projectUuid: runRow.project_uuid,
        });
        return { runRow, project };
    }

    async getRunStatus(
        user: SessionUser,
        aiWritebackRunUuid: string,
    ): Promise<{
        status: AiWritebackRunStatus;
        prUrl: string | null;
        errorMessage: string | null;
    }> {
        const { status, prUrl, errorMessage } = await this.getRunSnapshot(
            user,
            aiWritebackRunUuid,
        );
        return { status, prUrl, errorMessage };
    }

    /**
     * Like {@link getRunStatus} but also returns row timestamps and the run
     * source, which the MCP tasks/get handler needs for the task's
     * createdAt/lastUpdatedAt and to scope the task namespace to runs it
     * issued handles for. Kept separate so the public status endpoint's
     * response type is unchanged.
     */
    async getRunSnapshot(
        user: SessionUser,
        aiWritebackRunUuid: string,
    ): Promise<{
        projectUuid: string;
        status: AiWritebackRunStatus;
        prUrl: string | null;
        errorMessage: string | null;
        createdAt: Date;
        updatedAt: Date;
        source: AiWritebackSource;
    }> {
        const { runRow } = await this.getAuthorizedRun(
            user,
            aiWritebackRunUuid,
        );
        return {
            projectUuid: runRow.project_uuid,
            status: runRow.status,
            prUrl: runRow.pr_url,
            errorMessage: runRow.error_message,
            createdAt: runRow.created_at,
            updatedAt: runRow.updated_at,
            source: runRow.source,
        };
    }

    /**
     * Cooperatively cancels a run: flips a still-running row to 'cancelled'
     * (all stage/terminal persist helpers skip terminal rows, so the run can
     * never flip back to ready or error). Cancellation and git side effects
     * arbitrate atomically: the pipeline claims the row (claimForFinalize)
     * before any commit/push/PR, so either the cancel wins and no pull
     * request is ever opened, or the finalize wins and the cancel is refused
     * (`cancelled: false` with the finalizing/terminal status). Sandbox work
     * in flight may still complete either way.
     *
     * Only 'mcp'-sourced runs are cancellable — task handles are only issued
     * for those; any other source reads as not found. Cancelling requires
     * manage:SourceCode (matching run creation), stricter than the view-level
     * tasks/get: a view-only caller can read the task but their cancel is
     * normalized to not-found by the MCP layer.
     */
    async cancelRun(
        user: SessionUser,
        aiWritebackRunUuid: string,
    ): Promise<{ cancelled: boolean; status: AiWritebackRunStatus }> {
        const { runRow, project } = await this.getAuthorizedRun(
            user,
            aiWritebackRunUuid,
        );
        if (runRow.source !== 'mcp') {
            throw new NotFoundError(
                `Writeback run ${aiWritebackRunUuid} not found`,
            );
        }
        await this.assertCanManageSourceCode(
            user,
            project,
            runRow.project_uuid,
            'cancel',
            runRow.ai_writeback_run_uuid,
        );
        const cancelled =
            await this.aiWritebackRunModel.markCancelled(aiWritebackRunUuid);
        if (cancelled) {
            await logAgentContentWrite({
                model: this.agentActionLogModel,
                agentIdentity: getContentWriteAgentIdentity({
                    userUuid: user.userUuid,
                    organizationUuid: user.organizationUuid,
                }),
                projectUuid: runRow.project_uuid,
                objectType: 'ai_writeback_run',
                objectUuid: runRow.ai_writeback_run_uuid,
                versionUuid: null,
                action: 'cancel',
            });
            return { cancelled: true, status: 'cancelled' };
        }
        // Lost the race (or already terminal): report the settled status
        const settled =
            await this.aiWritebackRunModel.findByUuid(aiWritebackRunUuid);
        if (!settled) {
            // Deleted between authorization and the cancel attempt: keep the
            // normalized not-found contract instead of reporting stale state
            throw new NotFoundError(
                `Writeback run ${aiWritebackRunUuid} not found`,
            );
        }
        return { cancelled: false, status: settled.status };
    }

    /**
     * Repository editing builds Claude Code credentials from the instance
     * config and picks its dbt source through the instance decision provider,
     * neither of which is organization-aware. Rather than send prompts and
     * repository context outside a Bedrock org's region, refuse until writeback
     * can run on the organization's own Bedrock configuration.
     */
    private async assertWritebackProviderSupported(
        organizationUuid: string | undefined,
        projectUuid: string | null,
        action: 'enqueue' | 'update' = 'enqueue',
    ): Promise<void> {
        if (
            await this.orgAiCopilotConfigResolver.isOrgBedrockRouted(
                organizationUuid,
                projectUuid,
            )
        ) {
            const scope = agentExecutionContext.getStore();
            const error = new ForbiddenError(
                'AI repository editing is not yet supported for organizations configured with Amazon Bedrock.',
            );
            if (scope)
                await recordAgentRefusal({
                    model: this.agentActionLogModel,
                    userUuid: scope.writerUuid,
                    organizationUuid,
                    projectUuid: null,
                    objectType: 'ai_writeback_run',
                    action,
                    policyLayer: 'writeback_policy',
                    reasonCode: 'writeback_provider_unsupported',
                    error,
                });
            throw error;
        }
    }

    private static getAgentSurface(
        source: AiWritebackSource,
    ): AgentActorSurface {
        switch (source) {
            case 'mcp':
                return AgentActorSurface.MCP;
            case 'slack':
                return AgentActorSurface.SLACK_AGENT;
            case 'web':
            case 'admin_review':
                return AgentActorSurface.IN_APP_AGENT;
            case 'api':
            case 'changeset':
                return AgentActorSurface.API;
            default:
                return assertUnreachable(source, 'Unknown writeback source');
        }
    }

    private async runCodingAgent(
        args: AiWritebackRunArgs,
        config: CodingAgentConfig,
        assertPublishAllowed: (() => Promise<void>) | null = null,
    ): Promise<AiWritebackRunResult> {
        await this.assertWritebackProviderSupported(
            args.user.organizationUuid,
            args.projectUuid,
            'update',
        );
        const {
            user,
            projectUuid,
            prompt,
            prUrl,
            startNewPullRequest,
            aiThreadUuid,
            source,
            dbtSourceUuid,
            onProgress,
            aiWritebackRunUuid,
        } = args;
        const runStartedAt = performance.now();
        const persistStage = (stage: AiWritebackFailureStage): void => {
            if (!aiWritebackRunUuid) return;
            this.aiWritebackRunModel
                .updateStageIfInProgress(aiWritebackRunUuid, stage)
                .catch((error: unknown) => {
                    this.logger.warn(
                        `AiWriteback: failed to persist run stage — ignoring: ${getErrorMessage(error)}`,
                    );
                });
        };
        const persistTerminalStatus = async (
            write: () => Promise<boolean>,
            label: string,
        ): Promise<boolean> => {
            if (!aiWritebackRunUuid) return true;
            const maxAttempts = 3;
            for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
                try {
                    // eslint-disable-next-line no-await-in-loop
                    return await write();
                } catch (error) {
                    if (attempt === maxAttempts) {
                        this.logger.warn(
                            `AiWriteback: failed to persist ${label} after ${maxAttempts} attempts — reporting to Sentry: ${getErrorMessage(error)}`,
                        );
                        Sentry.captureException(error, {
                            tags: {
                                errorType:
                                    'AiWritebackPersistTerminalStatusFailed',
                                label,
                            },
                            extra: { aiWritebackRunUuid },
                        });
                        return true;
                    }
                    // eslint-disable-next-line no-await-in-loop
                    await new Promise((resolve) => {
                        setTimeout(resolve, 200 * attempt);
                    });
                }
            }
            return true;
        };
        const persistRunReady = (finalPrUrl: string | null): Promise<boolean> =>
            persistTerminalStatus(
                () =>
                    this.aiWritebackRunModel.markReady(aiWritebackRunUuid!, {
                        branchName: null,
                        prUrl: finalPrUrl,
                    }),
                'run ready status',
            );
        const persistRunFailed = (error: unknown): Promise<boolean> =>
            persistTerminalStatus(
                () =>
                    this.aiWritebackRunModel.markError(
                        aiWritebackRunUuid!,
                        AiWritebackService.truncateEnd(
                            getErrorMessage(error),
                            4000,
                        ),
                    ),
                'run error status',
            );

        // Ordered, structured log of every step (stages + per-file actions),
        // persisted as the writeback step rows so the post-reload view matches
        // what was shown live. Consecutive duplicates are suppressed.
        const stepLog: AiWritebackStep[] = [];
        // Wrap the optional onProgress in a try/catch so a misbehaving caller
        // (e.g. a Slack `chat.update` 429 that wasn't caught upstream) can
        // never take down the writeback run itself. Progress is best-effort.
        const reportProgress = (message: string): void => {
            if (!onProgress) return;
            try {
                onProgress(message);
            } catch (error) {
                this.logger.debug(
                    `AiWriteback: onProgress threw — ignoring: ${getErrorMessage(error)}`,
                );
            }
        };
        // Record one structured step: dedup against the previous, persist it,
        // and stream its one-line form for live progress (Slack/web).
        const recordStep = (step: AiWritebackStep): void => {
            const text = formatWritebackStep(step);
            const last = stepLog[stepLog.length - 1];
            if (last && formatWritebackStep(last) === text) return;
            stepLog.push(step);
            reportProgress(text);
        };

        // Mark the run as picked up by a worker (pending → 'install') before any
        // real work, so the stale sweeper can tell a run a worker is actively
        // running from one not yet started by any worker (which stays 'pending'
        // and must never be swept). Best-effort: a mark failure only risks a
        // rare dying run staying 'pending' and unswept — no worse than before
        // this guard existed.
        if (aiWritebackRunUuid) {
            await this.aiWritebackRunModel
                .updateStageIfInProgress(aiWritebackRunUuid, 'install')
                .catch((error: unknown) => {
                    this.logger.warn(
                        `AiWriteback: failed to mark run started — ${getErrorMessage(
                            error,
                        )}`,
                    );
                });
        }

        let prepared: PreparedTurn;
        try {
            prepared = await this.prepareTurn({
                user,
                projectUuid,
                prompt,
                aiThreadUuid,
                dbtSourceUuid,
                prUrl,
                startNewPullRequest,
                continuesThreadPullRequest: args.continuesThreadPullRequest,
            });
        } catch (error) {
            await persistRunFailed(error);
            throw error;
        }

        // The project has more than one dbt source and the prompt didn't pin a
        // single one down. Ask the caller to choose before spending a sandbox —
        // no clone, no PR. The caller re-runs with the chosen `dbtSourceUuid`.
        if (prepared.kind === 'select') {
            this.logger.info('AI writeback needs a dbt source selection', {
                event: 'ai_writeback.run.needs_selection',
                source,
                projectUuid,
                aiThreadUuid: aiThreadUuid ?? null,
                optionCount: prepared.options.length,
            });
            await persistRunFailed(
                new Error(
                    `This project has more than one dbt source; re-run naming one of: ${prepared.options.map((o) => o.name).join(', ')}`,
                ),
            );
            return AiWritebackService.buildDbtSourceSelectionResult(
                prepared.projectName,
                prepared.options,
            );
        }
        const { turn } = prepared;

        this.logger.info('AI writeback run started', {
            event: 'ai_writeback.run.started',
            source,
            projectUuid,
            aiThreadUuid: aiThreadUuid ?? null,
            isResume: turn.isResume,
            warehouseType: turn.warehouseType,
        });

        const repository = `${turn.gitConnection.owner}/${turn.gitConnection.repo}`;

        // Route the concurrency guard to the WORKSTREAM, not the repo: resuming
        // the same PR (same sandbox) serializes, but editing two different PRs —
        // even on the same repo — runs in parallel. A fresh turn has no row yet,
        // so it locks on `new::repo` to still serialize an accidental double-open
        // of the same repo. One-shots (no thread) are independent. Asserted before
        // tracking so a rejection neither starts analytics nor enters the finally
        // that clears the winner's slot.
        const lockKey = workstreamLockKey(aiThreadUuid, turn, repository);
        try {
            this.assertTurnSlotAvailable(
                aiThreadUuid,
                lockKey,
                turn.existingRow,
            );
        } catch (error) {
            await persistRunFailed(error);
            throw error;
        }

        const tracker = this.startTracking({
            user,
            projectUuid,
            turn,
            workstream: config.mode,
            aiThreadUuid,
            promptUuid: args.promptUuid,
        });

        let failureStage: AiWritebackFailureStage = 'install';
        let stageStartedAt = Date.now();
        const setStage: SetStage = (stage) => {
            const now = Date.now();
            // Log every transition so a run reads as a timeline in the logs and
            // a stall is immediately attributable to the stage it happened in.
            this.logger.info('AI writeback stage complete', {
                event: 'ai_writeback.run.stage',
                source,
                aiThreadUuid: aiThreadUuid ?? null,
                stage: failureStage,
                nextStage: stage,
                durationMs: now - stageStartedAt,
            });
            this.prometheusMetrics?.observeAiWritebackStageDuration(
                failureStage,
                now - stageStartedAt,
            );
            failureStage = stage;
            stageStartedAt = now;
            persistStage(stage);
            // Stages can opt out of progress reporting by returning null
            // from progressTextForStage when their label would duplicate
            // the parent tool's heading or otherwise add no signal.
            const progressText = progressTextForStage(stage);
            if (progressText !== null) {
                recordStep({ kind: 'stage', label: progressText });
            }
        };

        let sandbox: SandboxHandle | undefined;
        let sandboxUuid: string | undefined;
        let repoContext: RepoContext | null = null;
        // Default to preserving a resumed sandbox through failures — its
        // sandbox_uuid is referenced by an ai_writeback_thread row and killing
        // it would poison the row for every future turn. Fresh turns have no
        // such row, so the default kill is fine.
        let pauseOnExit = turn.isResume;
        // Acquire the in-flight slot last, right before the work. The in-memory
        // Set serializes turns on THIS instance; the cross-pod guard below adds a
        // Postgres advisory lock so a racing turn on another instance is rejected
        // too (H1). Acquired immediately before the try so the finally always
        // releases it — no throw-bearing statement sits in between.
        this.acquireTurnSlot(aiThreadUuid, lockKey);
        const workstreamLock = lockKey
            ? await this.aiWritebackThreadModel.acquireWorkstreamLock(lockKey)
            : null;
        if (lockKey && !workstreamLock) {
            this.releaseTurnSlot(aiThreadUuid, lockKey);
            const lockBusyError = new ParameterError(
                turn.existingRow
                    ? 'An edit is already in progress for this pull request (possibly on another server instance). Please wait for it to finish before making another change.'
                    : 'An edit is already in progress for this repository (possibly on another server instance). Please wait for it to finish before making another change.',
            );
            await persistRunFailed(lockBusyError);
            throw lockBusyError;
        }
        try {
            const installation = await turn.provider.resolveInstallation(
                turn.organizationUuid,
                { user, connection: turn.gitConnection },
            );

            const adopt = (url: string) =>
                turn.provider.adoptPullRequest({
                    prUrl: url,
                    connection: turn.gitConnection,
                    installation,
                });
            let adoptedPr: AdoptedPullRequest | null = null;
            if (!turn.existingRow) {
                adoptedPr = prUrl
                    ? await adopt(prUrl)
                    : await this.findThreadPullRequestToContinue({
                          continues: !!args.continuesThreadPullRequest,
                          startNewPullRequest: !!startNewPullRequest,
                          aiThreadUuid: aiThreadUuid ?? null,
                          adopt,
                      });
            }

            ({ sandbox, sandboxUuid } = await this.acquireSandbox({
                organizationUuid: turn.organizationUuid,
                projectUuid,
                cloneTarget: turn.provider.getCloneTarget(
                    turn.gitConnection,
                    installation,
                ),
                existingRow: turn.existingRow,
                adoptBranch:
                    adoptedPr?.headRef ??
                    (turn.gitConnection.provider ===
                        PullRequestProvider.BITBUCKET ||
                    (turn.gitConnection.provider ===
                        PullRequestProvider.GITHUB &&
                        turn.gitConnection.semanticLayer === 'lightdash')
                        ? turn.gitConnection.branch || null
                        : null),
                setStage,
                templateRef: config.resolveTemplateRef(),
                strictCredentialCleanup:
                    turn.gitConnection.provider ===
                    PullRequestProvider.BITBUCKET,
            }));
            if (
                turn.existingRow?.pr_url &&
                turn.provider === this.githubProvider
            ) {
                const synced =
                    await this.githubProvider.syncSandboxWithPullRequest({
                        sandbox,
                        connection: turn.gitConnection,
                        installation,
                        prUrl: turn.existingRow.pr_url,
                    });
                if (synced.length > 0) {
                    this.logger.info(
                        `AiWriteback: synced ${synced.length} file(s) changed outside the agent into the resumed sandbox`,
                    );
                }
            }

            setStage('agent');
            const setup = await config.buildAgentSetup({
                sandbox,
                turn,
                repository,
            });
            repoContext = setup.repoContext;
            const agent = await this.runAgentInSandbox({
                sandbox,
                systemPrompt: setup.systemPrompt,
                prompt,
                isResume: turn.isResume,
                source,
                recordStep,
                allowedTools: setup.allowedTools,
                disallowedTools: setup.disallowedTools,
                addDirs: setup.addDirs,
                model: setup.model,
                warehouseType: turn.warehouseType,
                beforeAgentRun: () => config.beforeAgentRun(sandbox!, turn),
                afterAgentRun: () => config.afterAgentRun(sandbox!),
            });

            const {
                title: prTitle,
                description: prDescription,
                summary: prSummary,
                sanitizedStdout,
            } = extractPrMetadata(agent.stdout);
            this.logger.info(
                `AiWriteback: extracted PR metadata from stdout (title=${
                    prTitle !== null
                }, description=${prDescription !== null})`,
            );

            const { hasChanges } = await sandbox.git.status(CWD);

            // The agent crashed mid-run. The working tree may be in a
            // partial/inconsistent state, so skip the push/PR side-effects
            // and surface the failure to the caller.
            if (agent.exitCode !== 0) {
                this.logger.warn(
                    'AI writeback agent exited non-zero, skipping PR',
                    {
                        event: 'ai_writeback.run.failed',
                        source,
                        projectUuid,
                        aiThreadUuid: aiThreadUuid ?? null,
                        sandboxId: sandbox.sandboxId,
                        failureStage,
                        exitCode: agent.exitCode,
                        errorMessage: 'Agent CLI exited non-zero',
                        warehouseType: turn.warehouseType,
                        totalDurationMs: Math.round(
                            performance.now() - runStartedAt,
                        ),
                    },
                );
                const crashPrUrl =
                    turn.existingRow?.pr_url ?? adoptedPr?.prUrl ?? null;
                throw new Error(
                    crashPrUrl
                        ? `The coding agent exited with code ${agent.exitCode} before making any new changes. The pull request from an earlier turn (${crashPrUrl}) is unaffected.`
                        : `The coding agent exited with code ${agent.exitCode} and no pull request was created.`,
                );
            }

            if (
                hasChanges &&
                (turn.gitConnection.provider === PullRequestProvider.GITHUB ||
                    turn.gitConnection.provider ===
                        PullRequestProvider.BITBUCKET) &&
                turn.gitConnection.semanticLayer === 'lightdash'
            ) {
                recordStep({
                    kind: 'compile',
                    label: 'Compiling native models',
                });
                await validateNativeSandbox({
                    sandbox,
                    projectSubPath: turn.gitConnection.projectSubPath,
                    warehouseType: turn.warehouseType,
                });
            }

            const checkStagedDeletions =
                hasChanges &&
                args.agentPermissionsApply &&
                (await this.agentPermissionService.isRestricted(
                    turn.organizationUuid,
                ));
            const sandboxForCommit = sandbox;
            const assertStagedChangesAllowed = checkStagedDeletions
                ? async () => {
                      const changes = await readStagedChanges(sandboxForCommit);
                      if (changes.exitCode !== 0) {
                          throw new UnexpectedServerError(
                              'Could not inspect repository changes before commit',
                          );
                      }
                      if (changes.deletions.length > 0) {
                          await this.agentPermissionService.assertOperation({
                              account: fromSession(user),
                              organizationUuid: turn.organizationUuid,
                              projectUuid,
                              kind: 'tool_effect',
                              key: 'editRepo.delete_file',
                              surface:
                                  agentExecutionContext.getStore()?.surface ??
                                  AiWritebackService.getAgentSurface(source),
                          });
                      }
                  }
                : null;

            // Finalize claim: atomic arbitration with tasks/cancel before any
            // external side effect (commit/push/PR all happen inside
            // applyAgentChanges). Losing the claim means the run went terminal
            // (cancelled or swept) — abort; winning it makes the row
            // uncancellable, so an acknowledged cancel can never race an
            // in-flight push into an unrecorded pull request.
            if (aiWritebackRunUuid) {
                const claimed =
                    await this.aiWritebackRunModel.claimForFinalize(
                        aiWritebackRunUuid,
                    );
                if (!claimed) {
                    const liveRow =
                        await this.aiWritebackRunModel.findByUuid(
                            aiWritebackRunUuid,
                        );
                    throw new WritebackRunAbortedError(
                        liveRow?.status ?? 'cancelled',
                    );
                }
            }

            const applied = await this.applyAgentChanges({
                sandbox,
                sandboxUuid,
                installation,
                hasChanges,
                adoptedPr,
                turn,
                user,
                projectUuid,
                aiThreadUuid,
                setStage,
                prTitle,
                prDescription,
                prSummary,
                workstream: config.mode,
                assertStagedChangesAllowed,
                assertPublishAllowed,
            });
            pauseOnExit = applied.pauseOnExit;

            tracker.completed({
                exitCode: agent.exitCode,
                hasChanges,
                prCreated: applied.prCreated,
                usage: agent.usage,
                repoContext,
            });

            this.logger.info('AI writeback run completed', {
                event: 'ai_writeback.run.completed',
                source,
                projectUuid,
                aiThreadUuid: aiThreadUuid ?? null,
                sandboxId: sandbox.sandboxId,
                isResume: turn.isResume,
                exitCode: agent.exitCode,
                hasChanges,
                prCreated: applied.prCreated,
                prUrl: applied.prUrl ?? null,
                warehouseType: turn.warehouseType,
                totalDurationMs: Math.round(performance.now() - runStartedAt),
            });
            this.prometheusMetrics?.observeAiWritebackRunDuration(
                performance.now() - runStartedAt,
                'success',
            );
            await persistRunReady(applied.prUrl);

            return {
                output: sanitizedStdout,
                exitCode: agent.exitCode,
                prUrl: applied.prUrl,
                prAction: getPrAction(applied),
                commitSha: applied.commitSha,
                additions: applied.additions,
                deletions: applied.deletions,
                projectName: turn.projectName,
                repository,
                steps: stepLog,
                dbtSourceUuid: turn.projectDbtSourceUuid,
            };
        } catch (error) {
            if (error instanceof WritebackCredentialCleanupError) {
                pauseOnExit = false;
                if (turn.existingRow) {
                    await this.aiWritebackThreadModel.deleteByUuid(
                        turn.existingRow.ai_writeback_thread_uuid,
                    );
                }
            }
            // A deliberate abort of an already-terminal run is not a failure:
            // keep it out of Sentry, error metrics, and failure analytics.
            if (error instanceof WritebackRunAbortedError) {
                this.logger.info(
                    'AI writeback run aborted — run already terminal',
                    {
                        event: 'ai_writeback.run.aborted',
                        source,
                        projectUuid,
                        aiThreadUuid: aiThreadUuid ?? null,
                        sandboxId: sandbox?.sandboxId ?? null,
                        runStatus: error.runStatus,
                        totalDurationMs: Math.round(
                            performance.now() - runStartedAt,
                        ),
                    },
                );
                throw error;
            }
            this.logger.error('AI writeback run failed', {
                event: 'ai_writeback.run.failed',
                source,
                projectUuid,
                aiThreadUuid: aiThreadUuid ?? null,
                sandboxId: sandbox?.sandboxId ?? null,
                failureStage,
                errorMessage: getErrorMessage(error),
                warehouseType: turn.warehouseType,
                totalDurationMs: Math.round(performance.now() - runStartedAt),
            });
            this.prometheusMetrics?.observeAiWritebackRunDuration(
                performance.now() - runStartedAt,
                'error',
            );
            if (!(
                error instanceof WritebackAgentAccessError && error.isRefusal
            ))
                Sentry.captureException(error, {
                    tags: {
                        errorType: 'AiWritebackRunFailed',
                        failureStage,
                    },
                    extra: {
                        projectUuid,
                        aiThreadUuid: aiThreadUuid ?? null,
                        sandboxId: sandbox?.sandboxId ?? null,
                    },
                });
            tracker.failed(failureStage, error, repoContext);
            await persistRunFailed(error);
            throw error;
        } finally {
            this.releaseTurnSlot(aiThreadUuid, lockKey);
            if (workstreamLock) {
                // Best-effort: unlocking failures must not mask the run's own
                // error, and the connection is returned to the pool regardless.
                try {
                    await workstreamLock.release();
                } catch (releaseError) {
                    this.logger.warn(
                        `AiWriteback: failed to release workstream advisory lock: ${getErrorMessage(
                            releaseError,
                        )}`,
                    );
                }
            }
            if (sandbox && sandboxUuid) {
                await this.releaseSandbox(
                    sandboxUuid,
                    sandbox,
                    pauseOnExit,
                    projectUuid,
                );
            }
        }
    }

    /**
     * Reject a turn that would race an in-flight workstream, or exceed the
     * per-thread concurrent-turn cap. Pure check — never mutates — so it can run
     * before tracking starts.
     */
    private assertTurnSlotAvailable(
        aiThreadUuid: string | undefined,
        lockKey: string | null,
        existingRow: AiWritebackThreadWithPrUrl | null,
    ): void {
        if (lockKey && this.inFlightWorkstreams.has(lockKey)) {
            throw new ParameterError(
                existingRow
                    ? 'An edit is already in progress for this pull request in this conversation. Please wait for it to finish before making another change.'
                    : 'An edit is already in progress for this repository in this conversation. Please wait for it to finish before making another change.',
            );
        }
        if (
            aiThreadUuid &&
            (this.inFlightTurnsByThread.get(aiThreadUuid) ?? 0) >=
                MAX_CONCURRENT_WORKSTREAM_TURNS_PER_THREAD
        ) {
            throw new ParameterError(
                `Too many edits are already in progress in this conversation (limit ${MAX_CONCURRENT_WORKSTREAM_TURNS_PER_THREAD}). Please wait for one to finish before making another change.`,
            );
        }
    }

    /** Take the workstream lock + a per-thread slot. Pairs with releaseTurnSlot. */
    private acquireTurnSlot(
        aiThreadUuid: string | undefined,
        lockKey: string | null,
    ): void {
        if (lockKey) this.inFlightWorkstreams.add(lockKey);
        if (aiThreadUuid) {
            this.inFlightTurnsByThread.set(
                aiThreadUuid,
                (this.inFlightTurnsByThread.get(aiThreadUuid) ?? 0) + 1,
            );
        }
    }

    /** Release the workstream lock + per-thread slot taken by acquireTurnSlot. */
    private releaseTurnSlot(
        aiThreadUuid: string | undefined,
        lockKey: string | null,
    ): void {
        if (lockKey) this.inFlightWorkstreams.delete(lockKey);
        if (aiThreadUuid) {
            const remaining =
                (this.inFlightTurnsByThread.get(aiThreadUuid) ?? 1) - 1;
            if (remaining <= 0) {
                this.inFlightTurnsByThread.delete(aiThreadUuid);
            } else {
                this.inFlightTurnsByThread.set(aiThreadUuid, remaining);
            }
        }
    }

    /**
     * Pre-flight: enforce source-specific rollout gates, the
     * `manage:SourceCode` permission, decide which dbt source the run targets,
     * and resolve everything from the request that doesn't require a sandbox.
     * Returns `kind: 'select'` instead when the project has several dbt sources
     * and the prompt doesn't pin one down — the caller asks the user to choose.
     */
    private async prepareTurn({
        user,
        projectUuid,
        prompt,
        aiThreadUuid,
        dbtSourceUuid,
        prUrl,
        startNewPullRequest,
        continuesThreadPullRequest,
    }: {
        user: SessionUser;
        projectUuid: string;
        prompt: string;
        aiThreadUuid: string | undefined;
        dbtSourceUuid: string | undefined;
        prUrl: string | null | undefined;
        startNewPullRequest: boolean | undefined;
        continuesThreadPullRequest?: boolean;
    }): Promise<PreparedTurn> {
        if (!isUserWithOrg(user)) {
            throw new WritebackAccessError(
                'no_org',
                'User is not part of an organization',
            );
        }

        const project = await this.projectModel.get(projectUuid);

        await this.assertCanManageSourceCode(user, project, projectUuid);
        // The thread's most-recent workstream row supplies the source
        // binding so a resume never retargets the cloned repo. A dbt thread
        // can now hold several workstreams; they all target the same project
        // dbt source, so the latest row is a correct source anchor.
        const boundStored = aiThreadUuid
            ? await this.aiWritebackThreadModel.findByAiThreadUuid(aiThreadUuid)
            : null;
        const boundExisting =
            boundStored &&
            boundStored.workstream === 'dbt-writeback' &&
            boundStored.sandbox_uuid !== null
                ? { ...boundStored, sandbox_uuid: boundStored.sandbox_uuid }
                : null;
        const dbtTarget = await this.resolveDbtTarget({
            organizationUuid: user.organizationUuid,
            projectUuid,
            project,
            prompt,
            dbtSourceUuid,
            existingRow: boundExisting,
        });
        if (dbtTarget.kind === 'select') {
            return {
                kind: 'select',
                projectName: project.name,
                options: dbtTarget.options,
            };
        }
        const provider = this.getGitProvider(
            dbtTarget.candidate.connection.type,
        );
        const gitConnection = provider.resolveConnection(
            dbtTarget.candidate.connection,
            {
                projectUuid,
                projectDbtSourceUuid: dbtTarget.candidate.sourceUuid,
            },
        );
        const projectDbtSourceUuid = dbtTarget.candidate.sourceUuid;
        const warehouseType =
            projectDbtSourceUuid === null
                ? (project.warehouseConnection?.type ?? null)
                : await this.projectModel.getDbtSourceWarehouseType(
                      projectUuid,
                      projectDbtSourceUuid,
                  );
        const dbtVersion = resolveSandboxDbtVersion(project.dbtVersion);

        const targetRepo = `${gitConnection.owner}/${gitConnection.repo}`;
        let storedRow: AiWritebackThreadWithPrUrl | null = null;
        if (aiThreadUuid && !startNewPullRequest) {
            storedRow = prUrl
                ? await this.aiWritebackThreadModel.findByAiThreadUuidAndPrUrl(
                      aiThreadUuid,
                      prUrl,
                  )
                : await this.aiWritebackThreadModel.findActiveWorkstreamByRepo(
                      aiThreadUuid,
                      targetRepo,
                  );
        }
        if (storedRow?.workstream === 'general') {
            throw new ParameterError(
                'This repository-editing workstream is retired. Start a new pull request to change the semantic layer.',
            );
        }

        // A null `sandbox_uuid` means an old pod inserted this row mid-rollout
        // (it set the legacy `sandbox_id` column the new code no longer reads),
        // so there's no resumable registry sandbox. Clear the stale row — by its
        // own uuid, since a thread may hold other repos' rows — and start fresh
        // rather than carry an unresumable pointer.
        if (storedRow && storedRow.sandbox_uuid === null) {
            await this.aiWritebackThreadModel.deleteByUuid(
                storedRow.ai_writeback_thread_uuid,
            );
        }
        let existingRow: ResumableWritebackThread | null =
            storedRow && storedRow.sandbox_uuid !== null
                ? { ...storedRow, sandbox_uuid: storedRow.sandbox_uuid }
                : null;

        // A workstream whose PR was deleted has its `pull_request_uuid` cleared
        // (FK ON DELETE SET NULL), so the join yields a null `pr_url`. Resuming it
        // would push onto an orphaned branch and then throw in applyAgentChanges,
        // discarding the agent's work. Instead treat the turn as FRESH: open a new
        // PR off the default branch. The new workstream row supersedes the stale
        // one (findActiveWorkstreamByRepo orders by created_at desc). (M4)
        if (existingRow && !existingRow.pr_url) {
            this.logger.info(
                `AiWriteback: workstream ${existingRow.ai_writeback_thread_uuid} has no live PR (deleted) — starting a fresh pull request instead of resuming.`,
            );
            existingRow = null;
        }

        // A thread is bound to its first PR. If that PR has since been merged or
        // closed (from the chat card or directly on the host), editing it again
        // would push onto a dead branch and silently orphan the change. Bail
        // before spinning up the sandbox and tell the user to start a new
        // thread. (Pasted-link turns are validated separately in adoptPullRequest.)
        if (existingRow?.pr_url) {
            const installation = await provider.resolveInstallation(
                user.organizationUuid,
                { user, connection: gitConnection },
            );
            const editState = await provider.getPullRequestEditState({
                prUrl: existingRow.pr_url,
                connection: gitConnection,
                installation,
            });
            if (!editState.editable && editState.reason) {
                // Studio's draft is the thread's open pull request, so once it settles the next save starts a new one.
                if (!continuesThreadPullRequest) {
                    throw new WritebackThreadPrClosedError(editState.reason);
                }
                this.logger.info(
                    `AiWriteback: workstream ${existingRow.ai_writeback_thread_uuid} pull request is ${editState.reason}; starting a fresh pull request.`,
                );
                existingRow = null;
            }
        }

        return {
            kind: 'run',
            turn: {
                organizationUuid: user.organizationUuid,
                projectName: project.name,
                provider,
                gitConnection,
                projectDbtSourceUuid,
                existingRow,
                isResume: existingRow !== null,
                warehouseType,
                dbtVersion,
            },
        };
    }

    /**
     * The shared `manage:SourceCode` gate for any coding-agent write. Mirrors
     * GitIntegrationService's PR-creating paths: writes open a PR from a fresh
     * feature branch, so `isProtectedBranch: false`.
     */
    private async assertCanManageSourceCode(
        user: SessionUser,
        project: Awaited<ReturnType<ProjectModel['get']>>,
        projectUuid: string,
        action: 'enqueue' | 'cancel' | 'close' | 'update' = 'enqueue',
        objectUuid: string | null = null,
    ): Promise<void> {
        const canManage = this.createAuditedAbility(user).can(
            'manage',
            subject('SourceCode', {
                organizationUuid: project.organizationUuid,
                projectUuid,
                isProtectedBranch: false,
            }),
        );
        if (!canManage) {
            const error = new ForbiddenError();
            await recordAgentRefusal({
                model: this.agentActionLogModel,
                userUuid: user.userUuid,
                organizationUuid: project.organizationUuid,
                projectUuid,
                objectType: 'ai_writeback_run',
                action,
                objectUuid,
                policyLayer: 'writeback_policy',
                reasonCode: 'source_code_manage_forbidden',
                error,
            });
            throw error;
        }
    }

    /**
     * Build the candidate dbt sources a writeback run can target: the project's
     * primary dbt connection (precedence 0) plus any additional
     * `project_dbt_sources`, keeping only the git-backed ones — GitHub/GitLab
     * are the only sources writeback can open a PR against. A non-git primary
     * (e.g. a local `dbt` or dbt-cloud project) is therefore dropped, but its
     * git-backed additional sources are still targetable. A project with no
     * additional sources yields just the primary — the single-source path.
     */
    private async listDbtTargetCandidates(
        projectUuid: string,
        project: { projectUuid: string; dbtConnection: DbtProjectConfig },
    ): Promise<DbtTargetCandidate[]> {
        const [identity, additional] = await Promise.all([
            this.projectModel.getDbtSourceIdentity(projectUuid),
            this.projectDbtSourcesModel.getSources(projectUuid),
        ]);
        const primary: DbtTargetCandidate | null =
            AiWritebackService.isWritebackTargetable(project.dbtConnection)
                ? {
                      sourceUuid: null,
                      optionUuid: identity.dbtSourceUuid,
                      name: identity.dbtSourceName,
                      isPrimary: true,
                      connection: project.dbtConnection,
                  }
                : null;
        const extra = additional.flatMap<DbtTargetCandidate>((dbtSource) =>
            dbtSource.dbtConnection &&
            AiWritebackService.isWritebackTargetable(dbtSource.dbtConnection)
                ? [
                      {
                          sourceUuid: dbtSource.projectDbtSourceUuid,
                          optionUuid: dbtSource.projectDbtSourceUuid,
                          name: dbtSource.name,
                          isPrimary: false,
                          connection: dbtSource.dbtConnection,
                      },
                  ]
                : [],
        );
        return primary ? [primary, ...extra] : extra;
    }

    private async getConfiguredRepositoryKeys(
        projectUuid: string,
        project: { projectUuid: string; dbtConnection: DbtProjectConfig },
        provider: DbtProjectType.GITHUB | DbtProjectType.GITLAB,
    ): Promise<Set<string>> {
        const candidates = await this.listDbtTargetCandidates(
            projectUuid,
            project,
        );
        return new Set(
            candidates
                .filter((candidate) => candidate.connection.type === provider)
                .map((candidate) =>
                    getProjectRepositoryKey(candidate.connection),
                )
                .filter((key): key is string => key !== null)
                .map((key) => key.toLowerCase()),
        );
    }

    /**
     * Decide which dbt source a turn targets. Precedence:
     * 1. a resumed thread stays bound to its original source (never re-infer, or
     *    a follow-up could retarget the sandbox's already-cloned repo);
     * 2. the only source, when the project has one, unconditionally;
     * 3. an explicit `dbtSourceUuid` (a UI picker, or an agent re-call);
     * 4. the source the prompt names, when exactly one matches;
     * otherwise return the candidates for the caller to choose from.
     */
    private async resolveDbtTarget({
        organizationUuid,
        projectUuid,
        project,
        prompt,
        dbtSourceUuid,
        existingRow,
    }: {
        organizationUuid: string;
        projectUuid: string;
        project: { projectUuid: string; dbtConnection: DbtProjectConfig };
        prompt: string;
        dbtSourceUuid: string | undefined;
        existingRow: ResumableWritebackThread | null;
    }): Promise<
        | { kind: 'resolved'; candidate: DbtTargetCandidate }
        | { kind: 'select'; options: AiWritebackDbtSourceOption[] }
    > {
        const candidates = await this.listDbtTargetCandidates(
            projectUuid,
            project,
        );

        // No git-backed source anywhere (non-git primary, no git additional
        // sources) — there's nothing to open a PR against. Mirror the connection
        // gate getGitProvider enforced when the primary was the only target.
        if (candidates.length === 0) {
            throw new WritebackGitNotConnectedError(
                null,
                `AI writeback requires a GitHub, GitLab or Bitbucket Cloud dbt source, but this project ("${project.dbtConnection.type}") has none`,
            );
        }

        if (existingRow) {
            const bound = candidates.find(
                (c) => c.sourceUuid === existingRow.project_dbt_source_uuid,
            );
            if (bound) {
                return { kind: 'resolved', candidate: bound };
            }
            // The bound source is null (the primary) or was deleted after the
            // thread started (FK SET NULL). Prefer the primary — but it is only a
            // candidate when git-backed, so `candidates[0]` is NOT always the
            // primary. Look it up explicitly, and when the primary is non-git
            // (absent) fall back to the first git-backed source.
            const primary = candidates.find((c) => c.isPrimary);
            return { kind: 'resolved', candidate: primary ?? candidates[0] };
        }

        if (candidates.length === 1) {
            return { kind: 'resolved', candidate: candidates[0] };
        }

        if (dbtSourceUuid) {
            const chosen = candidates.find(
                (c) => c.optionUuid === dbtSourceUuid,
            );
            if (chosen) {
                return { kind: 'resolved', candidate: chosen };
            }
            return {
                kind: 'select',
                options: candidates.map(AiWritebackService.toDbtSourceOption),
            };
        }

        const decisions =
            await this.orgAiCopilotConfigResolver.getDecisionClient(
                organizationUuid,
                projectUuid,
            );
        if (decisions) {
            const options = candidates.map(
                AiWritebackService.toDbtSourceOption,
            );
            const selected = await selectWritebackSource(
                decisions,
                prompt,
                options,
            );
            const candidate = candidates.find(
                (source) => source.optionUuid === selected,
            );
            return candidate
                ? { kind: 'resolved', candidate }
                : { kind: 'select', options };
        }

        // Score each candidate by how specifically the prompt names it (the
        // length of the longest identifier of it found in the prompt), then take
        // the single best. Scoring by length — not just "matched at all" — is
        // what disambiguates prefix-related names: a prompt saying "jaffle-2"
        // matches both `jaffle` and `jaffle-2` as substrings, but `jaffle-2` is
        // the more specific (longer) match and wins. A tie for the top score
        // (e.g. the prompt names two sources) stays ambiguous and asks.
        const scored = candidates
            .map((candidate) => ({
                candidate,
                score: AiWritebackService.dbtSourceMatchScore(
                    prompt,
                    candidate,
                ),
            }))
            .filter((s) => s.score > 0);
        if (scored.length > 0) {
            const topScore = Math.max(...scored.map((s) => s.score));
            const top = scored.filter((s) => s.score === topScore);
            if (top.length === 1) {
                return { kind: 'resolved', candidate: top[0].candidate };
            }
        }

        return {
            kind: 'select',
            options: candidates.map(AiWritebackService.toDbtSourceOption),
        };
    }

    private static isWritebackTargetable(
        connection: DbtProjectConfig,
    ): boolean {
        return getWritebackConnectionSupport(connection).editDbtProject;
    }

    /** Git identity safe to surface (repo/branch/subpath); nulls for non-git. */
    private static dbtSourceGitIdentity(connection: DbtProjectConfig): {
        repository: string | null;
        branch: string | null;
        projectSubPath: string | null;
    } {
        if (
            connection.type === DbtProjectType.GITHUB ||
            connection.type === DbtProjectType.GITLAB ||
            connection.type === DbtProjectType.BITBUCKET ||
            connection.type === DbtProjectType.AZURE_DEVOPS
        ) {
            return {
                repository: connection.repository,
                branch: connection.branch,
                projectSubPath: connection.project_sub_path,
            };
        }
        return { repository: null, branch: null, projectSubPath: null };
    }

    private static toDbtSourceOption(
        candidate: DbtTargetCandidate,
    ): AiWritebackDbtSourceOption {
        return {
            projectDbtSourceUuid: candidate.optionUuid,
            name: candidate.name,
            isPrimary: candidate.isPrimary,
            ...AiWritebackService.dbtSourceGitIdentity(candidate.connection),
        };
    }

    /**
     * How specifically the prompt names this dbt source: the length of the
     * longest identifier of it (full `owner/repo`, the repo name, or a
     * non-generic source name) that appears in the prompt, or 0 if none do.
     * Returning a length — rather than a boolean — lets the caller prefer the
     * most specific match, so prefix-related names (`jaffle` vs `jaffle-2`)
     * disambiguate to the longer one instead of colliding.
     */
    private static dbtSourceMatchScore(
        prompt: string,
        candidate: DbtTargetCandidate,
    ): number {
        const haystack = prompt.toLowerCase();
        const { repository } = AiWritebackService.dbtSourceGitIdentity(
            candidate.connection,
        );
        const needles: string[] = [];
        if (repository) {
            needles.push(repository.toLowerCase());
            const repoName = repository.split('/').pop();
            if (repoName) {
                needles.push(repoName.toLowerCase());
            }
        }
        if (
            candidate.name !== DEFAULT_PROJECT_DBT_SOURCE_NAME &&
            candidate.name.trim().length >= 3
        ) {
            needles.push(candidate.name.toLowerCase());
        }
        return needles
            .filter((needle) => needle.length >= 3 && haystack.includes(needle))
            .reduce((best, needle) => Math.max(best, needle.length), 0);
    }

    /**
     * The "which dbt source?" response: a normal run result that opened no PR,
     * carrying the options to choose from plus a human-readable `output` so every
     * surface (API, MCP, Slack, web) can present the choice with no bespoke code.
     */
    private static buildDbtSourceSelectionResult(
        projectName: string,
        options: AiWritebackDbtSourceOption[],
    ): AiWritebackRunResult {
        const lines = options.map((option) => {
            const repo = option.repository ? ` (${option.repository})` : '';
            const tag = option.isPrimary ? ' [primary]' : '';
            return `- ${option.name}${repo}${tag}`;
        });
        const output = [
            "This project has more than one dbt source, so I couldn't tell which one to change. Pick one and run the writeback again with that dbt source selected:",
            ...lines,
        ].join('\n');
        return {
            output,
            exitCode: 0,
            prUrl: null,
            prAction: null,
            commitSha: null,
            additions: null,
            deletions: null,
            projectName,
            repository: '',
            steps: [],
            dbtSourceUuid: null,
            needsDbtSourceSelection: true,
            dbtSourceOptions: options,
        };
    }

    /**
     * Fire the `ai_writeback.started` event and return bound `completed` /
     * `failed` closures so the inline analytics calls stay out of `run()`.
     */
    private startTracking({
        user,
        projectUuid,
        turn,
        workstream,
        aiThreadUuid,
        promptUuid,
    }: {
        user: SessionUser;
        projectUuid: string;
        turn: TurnContext;
        workstream: CodingAgentConfig['mode'];
        aiThreadUuid: string | undefined;
        promptUuid: string | undefined;
    }) {
        const eventBase = {
            organizationId: turn.organizationUuid,
            projectId: projectUuid,
            threadId: aiThreadUuid ?? null,
            promptId: promptUuid ?? null,
            owner: turn.gitConnection.owner,
            repo: turn.gitConnection.repo,
            isResume: turn.isResume,
            workstream,
        };
        const startedAt = Date.now();

        this.analytics.track({
            event: 'ai_writeback.started',
            userId: user.userUuid,
            properties: eventBase,
        });

        return {
            completed: (props: {
                exitCode: number;
                hasChanges: boolean;
                prCreated: boolean;
                usage: AiWritebackUsage | null;
                repoContext: RepoContext | null;
            }) =>
                this.analytics.track({
                    event: 'ai_writeback.completed',
                    userId: user.userUuid,
                    properties: {
                        ...eventBase,
                        exitCode: props.exitCode,
                        hasChanges: props.hasChanges,
                        prCreated: props.prCreated,
                        totalDurationMs: Date.now() - startedAt,
                        costUsd: props.usage?.costUsd ?? null,
                        inputTokens: props.usage?.inputTokens ?? null,
                        outputTokens: props.usage?.outputTokens ?? null,
                        cacheReadInputTokens:
                            props.usage?.cacheReadInputTokens ?? null,
                        cacheCreationInputTokens:
                            props.usage?.cacheCreationInputTokens ?? null,
                        numTurns: props.usage?.numTurns ?? null,
                        durationApiMs: props.usage?.durationApiMs ?? null,
                        ...getRepoContextAnalyticsProperties(props.repoContext),
                    },
                }),
            failed: (
                stage: AiWritebackFailureStage,
                error: unknown,
                repoContext: RepoContext | null,
            ) =>
                this.analytics.track({
                    event: 'ai_writeback.failed',
                    userId: user.userUuid,
                    properties: {
                        ...eventBase,
                        failureStage: stage,
                        errorMessage: getErrorMessage(error),
                        totalDurationMs: Date.now() - startedAt,
                        ...getRepoContextAnalyticsProperties(repoContext),
                    },
                }),
        };
    }

    /**
     * Return a running sandbox with the repo present at `CWD`. Resume the
     * stored sandbox when an existing conversation row is provided; otherwise
     * create a fresh sandbox and clone the repo into it. When `adoptBranch` is
     * set, the fresh clone checks out that branch (the pasted PR's head) so the
     * agent edits on top of the existing PR.
     */
    private async acquireSandbox({
        organizationUuid,
        projectUuid,
        cloneTarget,
        existingRow,
        adoptBranch,
        setStage,
        templateRef,
        strictCredentialCleanup = false,
    }: {
        organizationUuid: string;
        projectUuid: string;
        cloneTarget: CloneTarget;
        existingRow: ResumableWritebackThread | null;
        adoptBranch: string | null;
        setStage: SetStage;
        templateRef: string;
        strictCredentialCleanup?: boolean;
    }): Promise<{ sandbox: SandboxHandle; sandboxUuid: string }> {
        setStage('sandbox');

        if (existingRow) {
            try {
                const { sandbox } = await this.resumeSandbox(
                    existingRow.sandbox_uuid,
                    projectUuid,
                );
                return { sandbox, sandboxUuid: existingRow.sandbox_uuid };
            } catch (error) {
                // The persisted sandbox is gone (snapshot GC'd, reaped, or some
                // other permanent failure). GC the dead registry sandbox and
                // clear THIS (thread, repo) row only — other repos' rows on the
                // same thread keep their sandboxes — so the next turn for this
                // repo starts fresh instead of looping on the dead reference.
                this.logger.warn(
                    `AiWriteback: failed to resume sandbox ${existingRow.sandbox_uuid} — clearing conversation row (ai_thread_uuid=${existingRow.ai_thread_uuid}, repo=${existingRow.target_repo}): ${getErrorMessage(error)}`,
                );
                if (!(error instanceof SandboxExpiredError)) {
                    await this.getSandboxManager().destroy({
                        sandboxUuid: existingRow.sandbox_uuid,
                    });
                }
                await this.aiWritebackThreadModel.deleteByUuid(
                    existingRow.ai_writeback_thread_uuid,
                );
                throw new ParameterError(
                    'This writeback conversation has expired. Please start a new one.',
                );
            }
        }

        const { sandbox, sandboxUuid } = await this.createSandbox(
            organizationUuid,
            projectUuid,
            templateRef,
        );

        setStage('clone');
        // Clone over HTTPS with the access token as the password (provider-
        // built target). `depth: 1` keeps the clone shallow (we only need the
        // tip to branch off) and `timeoutMs` overrides the E2B SDK's 60s
        // default, which a slow clone was exceeding with `deadline_exceeded`.
        const cloneStartedAt = Date.now();
        try {
            await sandbox.git.clone(cloneTarget.url, {
                path: CWD,
                username: cloneTarget.username,
                password: cloneTarget.password,
                depth: 1,
                timeoutMs: GIT_TIMEOUT_MS,
                ...(adoptBranch ? { branch: adoptBranch } : {}),
            });
        } catch (error) {
            if (strictCredentialCleanup) {
                await this.getSandboxManager().destroy({ sandboxUuid });
                throw new ParameterError(
                    'Could not clone the Bitbucket repository. Check the project API token, repository access and configured branch.',
                );
            }
            throw error;
        }
        this.logger.info(
            `AiWriteback: repo cloned (sandboxId=${sandbox.sandboxId}, ${
                Date.now() - cloneStartedAt
            }ms)`,
        );

        // Scrub any clone credential the SDK may have persisted in `.git`
        // (remote URL or credential helper) so the agent — which has Read access
        // over the working tree — can't lift the token out of `.git/config` and
        // exfiltrate it via the PR (R4). The host commits via the API / explicit
        // push creds, so a credential-free remote URL is all the sandbox needs.
        if (strictCredentialCleanup) {
            try {
                await sandbox.commands.run(
                    `git -C ${CWD} remote set-url origin ${quoteShellArgument(cloneTarget.url)} && ` +
                        `if git -C ${CWD} config --local --get-regexp '^credential\\.' >/dev/null; then git -C ${CWD} config --local --remove-section credential; fi`,
                );
            } catch {
                await this.getSandboxManager().destroy({ sandboxUuid });
                throw new UnexpectedServerError(
                    'Could not remove Bitbucket clone credentials from the sandbox',
                );
            }
        } else {
            try {
                await sandbox.commands.run(
                    `git -C ${CWD} remote set-url origin ${cloneTarget.url} && ` +
                        `git -C ${CWD} config --remove-section credential 2>/dev/null; true`,
                );
            } catch (error) {
                this.logger.warn(
                    `AiWriteback: failed to scrub clone credentials from .git (sandboxId=${sandbox.sandboxId}): ${getErrorMessage(
                        error,
                    )}`,
                );
            }
        }

        return { sandbox, sandboxUuid };
    }

    /**
     * Stage a warehouse-credential-free `profiles.yml` copy at
     * {@link TMP_PROFILES_DIR} so the in-sandbox agent can compile without
     * discovering the profiles file, copying it, and hand-stripping Jinja —
     * deterministic plumbing that otherwise costs several LLM turns. Strips
     * every `{{ … }}` expression (env_var lookups, filters) to a literal so dbt
     * parses without any environment variables. Returns true when staged;
     * false (best-effort) leaves the agent's prompt fallback in place.
     */
    private async prepareProfiles(
        sandbox: SandboxHandle,
        projectSubPath: string,
    ): Promise<boolean> {
        const start = performance.now();
        try {
            const base =
                projectSubPath === '.' ? CWD : `${CWD}/${projectSubPath}`;
            const found = await sandbox.commands.run(
                `find ${quoteShellArgument(base)} -maxdepth 2 -name profiles.yml 2>/dev/null | head -1`,
                { cwd: CWD },
            );
            const profilesPath = found.stdout.trim();
            if (!profilesPath) {
                this.logger.info(
                    'AI writeback prepareProfiles: no profiles.yml found — agent will prepare it',
                    { event: 'ai_writeback.profiles.skipped', projectSubPath },
                );
                return false;
            }
            const raw = await sandbox.files.read(profilesPath);
            // Replace each Jinja expression with a literal so the copy needs no
            // env vars. Existing surrounding quotes (`"{{ … }}"`) wrap the
            // placeholder; bare expressions become a plain scalar.
            const patched = raw.replace(/\{\{.*?\}\}/g, 'placeholder');
            await sandbox.commands.run(`mkdir -p ${TMP_PROFILES_DIR}`, {
                cwd: CWD,
            });
            await sandbox.files.write(
                `${TMP_PROFILES_DIR}/profiles.yml`,
                patched,
            );
            this.logger.info(
                `AI writeback profiles staged (${AiWritebackService.elapsed(
                    start,
                )}ms, from ${profilesPath})`,
                {
                    event: 'ai_writeback.profiles.staged',
                    sandboxId: sandbox.sandboxId,
                },
            );
            return true;
        } catch (error) {
            this.logger.warn(
                `AI writeback prepareProfiles failed — agent will prepare it: ${getErrorMessage(
                    error,
                )}`,
                { event: 'ai_writeback.profiles.failed' },
            );
            return false;
        }
    }

    /**
     * Pre-compute a dbt project snapshot (project file, file tree, models/
     * YAML) so the agent doesn't burn turns rediscovering them. Returns null
     * on any failure — the run continues without the context block.
     */
    private async gatherRepoContext(
        sandbox: SandboxHandle,
        projectSubPath: string,
    ): Promise<RepoContext | null> {
        const start = performance.now();
        try {
            await sandbox.files.write(
                GATHER_REPO_CONTEXT_SANDBOX_PATH,
                buildGatherRepoContextScript(projectSubPath),
            );
            const result = await sandbox.commands.run(
                `bash ${GATHER_REPO_CONTEXT_SANDBOX_PATH}`,
                {
                    cwd: CWD,
                    timeoutMs: REPO_CONTEXT_TIMEOUT_MS,
                },
            );
            if (result.exitCode !== 0) {
                this.logger.warn(
                    `AiWriteback: gatherRepoContext exited non-zero (exit=${result.exitCode}) — running without context`,
                );
                return null;
            }
            // An empty listing is worse than no listing: the `full` branch
            // would emit an empty <repo_context> block alongside the "do NOT
            // run find/ls/Glob" instruction, leaving the agent with an empty
            // index and no sanctioned way to search. Fall through to null so
            // the block is omitted entirely.
            if (!result.stdout.trim()) {
                return null;
            }
            const bytes = Buffer.byteLength(result.stdout, 'utf8');
            // Past the cap the listing no longer fits the model's context
            // window alongside the prompt and the agent's own file reads, and
            // the run dies before doing any work. Hand over a directory digest
            // instead — the prompt then points the agent at Glob/Grep.
            if (bytes > REPO_CONTEXT_MAX_BYTES) {
                const { digest, fileCount } = summarizeRepoListing(
                    result.stdout,
                );
                this.logger.warn(
                    `AiWriteback: repo context too large to inject — summarising (sandboxId=${sandbox.sandboxId}, bytes=${bytes}, cap=${REPO_CONTEXT_MAX_BYTES}, files=${fileCount}, ${AiWritebackService.elapsed(start)}ms)`,
                    {
                        event: 'ai_writeback.repo_context.summarised',
                        sandboxId: sandbox.sandboxId,
                        bytes,
                        capBytes: REPO_CONTEXT_MAX_BYTES,
                        fileCount,
                        digestBytes: Buffer.byteLength(digest, 'utf8'),
                    },
                );
                return {
                    kind: 'summarised',
                    listing: digest,
                    fileCount,
                    bytes,
                };
            }
            this.logger.info(
                `AiWriteback: repo context gathered (sandboxId=${sandbox.sandboxId}, bytes=${bytes}, ${AiWritebackService.elapsed(start)}ms)`,
            );
            return { kind: 'full', listing: result.stdout };
        } catch (error) {
            this.logger.warn(
                `AiWriteback: gatherRepoContext failed — running without context: ${getErrorMessage(error)}`,
            );
            return null;
        }
    }

    /**
     * Write the system + user prompts to disk and pipe the user prompt into
     * the Claude Code CLI. On resume, `--continue` picks up the most recent
     * Claude session in `CWD` (preserved across pause/resume on the sandbox
     * filesystem).
     *
     * Prompts are written to files — rather than passed as arguments — so
     * arbitrary content (quotes, newlines, shell metacharacters) can't break
     * the command line.
     */
    private async runAgentInSandbox({
        sandbox,
        systemPrompt,
        prompt,
        isResume,
        source,
        recordStep,
        allowedTools,
        disallowedTools,
        addDirs,
        model,
        warehouseType,
        beforeAgentRun,
        afterAgentRun,
    }: {
        sandbox: SandboxHandle;
        systemPrompt: string;
        prompt: string;
        isResume: boolean;
        source: AiWritebackSource;
        recordStep: (step: AiWritebackStep) => void;
        /** Claude Code `--allowedTools` string for this mode. */
        allowedTools: string;
        /** Claude Code `--disallowedTools` string (paths denied under the allow). */
        disallowedTools: string | undefined;
        /** Extra `--add-dir` mounts beyond the repo CWD. */
        addDirs: string[];
        /** Anthropic model the CLI runs with. */
        model: string;
        /** For run-summary logging only; null when no warehouse is connected. */
        warehouseType: WarehouseTypes | null;
        /** Mode-specific setup run just before the CLI (e.g. dbt compile wrapper). */
        beforeAgentRun: () => Promise<void>;
        /** Mode-specific teardown run just after the CLI (e.g. dbt compile timings). */
        afterAgentRun: () => Promise<void>;
    }): Promise<{
        stdout: string;
        exitCode: number;
        usage: AiWritebackUsage | null;
    }> {
        await sandbox.files.write(SYSTEM_PROMPT_PATH, systemPrompt);
        await sandbox.files.write(PROMPT_PATH, prompt);

        await beforeAgentRun();

        // Run state folded from Claude Code's stream-json output. The final
        // assistant message wins for `assistantText` — it carries the
        // user-facing reply and the PR_TITLE/PR_DESCRIPTION blocks.
        let buffer = '';
        let assistantText = '';
        // Token/turn/cost usage from the run's `result` event, captured so the
        // caller can attach it to the `ai_writeback.completed` analytics event.
        let agentUsage: AiWritebackUsage | null = null;
        const toolCounts: Record<string, number> = {};

        let stderrTail = '';
        const appendStderrTail = (chunk: string) => {
            stderrTail = (stderrTail + chunk).slice(-STDERR_TAIL_BYTES);
        };

        // The CLI's own verdict on the run, kept so the failure path can report
        // *why* `claude -p` exited non-zero. The `result` event arrives and is
        // parsed moments before the subprocess exit propagates, so on a failed
        // run this is populated by the time the catch block reads it.
        let agentResult: { isError: boolean | null; subtype: string | null } = {
            isError: null,
            subtype: null,
        };

        const handleEvent = (event: unknown): void => {
            const interpreted = interpretAgentEvent(event);
            if (interpreted.type === 'result') {
                // `durationMs` is the agent's total wall-clock; `durationApiMs`
                // is the LLM-call portion, so `durationMs - durationApiMs`
                // approximates time spent in local tool execution (edits, git,
                // and `lightdash compile`). A large gap points at compile/IO
                // rather than model latency.
                const localToolMs =
                    interpreted.durationMs !== null &&
                    interpreted.durationApiMs !== null
                        ? interpreted.durationMs - interpreted.durationApiMs
                        : null;
                agentResult = {
                    isError: interpreted.isError,
                    subtype: interpreted.subtype,
                };
                agentUsage = {
                    costUsd: interpreted.costUsd,
                    inputTokens: interpreted.inputTokens,
                    outputTokens: interpreted.outputTokens,
                    cacheReadInputTokens: interpreted.cacheReadInputTokens,
                    cacheCreationInputTokens:
                        interpreted.cacheCreationInputTokens,
                    numTurns: interpreted.numTurns,
                    durationApiMs: interpreted.durationApiMs,
                };
                this.logger.info(
                    `AI writeback agent run summary (wall=${
                        interpreted.durationMs ?? '?'
                    }ms, api=${interpreted.durationApiMs ?? '?'}ms, local=${
                        localToolMs ?? '?'
                    }ms, turns=${interpreted.numTurns ?? '?'}, cost=$${
                        interpreted.costUsd ?? '?'
                    }, in=${interpreted.inputTokens ?? '?'}, out=${
                        interpreted.outputTokens ?? '?'
                    }, cacheRead=${
                        interpreted.cacheReadInputTokens ?? '?'
                    }, tools=${JSON.stringify(toolCounts)})`,
                    {
                        event: 'ai_writeback.run.summary',
                        source,
                        sandboxId: sandbox.sandboxId,
                        resultIsError: interpreted.isError,
                        resultSubtype: interpreted.subtype,
                        costUsd: interpreted.costUsd,
                        durationMs: interpreted.durationMs,
                        durationApiMs: interpreted.durationApiMs,
                        localToolMs,
                        numTurns: interpreted.numTurns,
                        inputTokens: interpreted.inputTokens,
                        outputTokens: interpreted.outputTokens,
                        cacheReadInputTokens: interpreted.cacheReadInputTokens,
                        cacheCreationInputTokens:
                            interpreted.cacheCreationInputTokens,
                        warehouseType,
                        toolCounts,
                    },
                );
                return;
            }
            if (interpreted.type === 'ignored') return;
            for (const toolCall of interpreted.toolCalls) {
                toolCounts[toolCall.name] =
                    (toolCounts[toolCall.name] ?? 0) + 1;
                this.logger.info('AI writeback agent tool call', {
                    event: 'ai_writeback.run.tool',
                    source,
                    sandboxId: sandbox.sandboxId,
                    toolName: toolCall.name,
                    summary: summarizeToolInput(toolCall.input),
                });
                // Surface the actual file the agent is touching ("Editing
                // fm_parts.yml", "Reading orders.yml") rather than a generic
                // phase, deduped so a repeated step doesn't spam the UI.
                const step = classifyToolStep(toolCall);
                if (step) {
                    recordStep(step);
                }
            }
            if (interpreted.text !== null) assistantText = interpreted.text;
        };

        const flushBuffer = (): void => {
            const { lines, remainder } = splitStreamBuffer(buffer);
            buffer = remainder;
            for (const line of lines) {
                if (line.trim()) {
                    try {
                        handleEvent(JSON.parse(line));
                    } catch {
                        this.logger.debug(
                            `AiWriteback: unparseable claude line: ${line.slice(0, 200)}`,
                        );
                    }
                }
            }
        };

        const continueFlag = isResume ? '--continue ' : '';
        const disallowedFlag = disallowedTools
            ? ` --disallowedTools "${disallowedTools}"`
            : '';
        let result;
        try {
            result = await sandbox.commands.run(
                `cat ${PROMPT_PATH} | claude -p ${continueFlag}` +
                    `--model ${model} ` +
                    `--append-system-prompt-file ${SYSTEM_PROMPT_PATH} ` +
                    // stream-json emits one event per line on stdout (assistant
                    // messages, tool_use blocks, tool_results, final cost summary).
                    // --verbose is required by the CLI when combining -p with
                    // stream-json output.
                    '--output-format stream-json --verbose ' +
                    // Claude Code confines Write/Edit to the cwd workspace, so any
                    // path the agent must write/read outside CWD (e.g. /tmp for PR
                    // metadata, the skills dirs) has to be added explicitly or the
                    // operation is refused. The mounts differ per mode.
                    `${addDirs.map((dir) => `--add-dir ${dir}`).join(' ')} ` +
                    `--allowedTools "${allowedTools}"${disallowedFlag}`,
                {
                    cwd: CWD,
                    timeoutMs: RUN_TIMEOUT_MS,
                    envs: this.getClaudeCodeEnv(),
                    onStdout: (chunk) => {
                        buffer += chunk;
                        flushBuffer();
                    },
                    onStderr: (chunk) => {
                        appendStderrTail(chunk);
                        this.logger.debug(
                            `AiWriteback: claude stderr: ${chunk.trimEnd()}`,
                        );
                    },
                },
            );
        } catch (error) {
            // The provider shim throws SandboxTimeoutError when RUN_TIMEOUT_MS
            // fires, and SandboxCommandError when the claude subprocess returns
            // a non-zero exit code. Both reach Sentry as the bare message ("exit
            // status 1") with no stderr — useless for debugging. Capture here so
            // the rich context (timeout flag, exit code, stderr tail) is attached
            // before the error bubbles up to the outer wrapSentryTransaction
            // catch (Sentry's Dedupe integration collapses the two events).
            const timedOut = error instanceof SandboxTimeoutError;
            const exitCode =
                error instanceof SandboxCommandError ? error.exitCode : null;
            // Prefer the error's stderr (the shim attaches the command's stderr
            // to SandboxCommandError) and fall back to our streamed tail; both
            // are clipped to STDERR_TAIL_BYTES so the payload stays small.
            const errStderr =
                error instanceof SandboxCommandError
                    ? (error.stderr ?? '')
                    : '';
            const stderrSnippet = (errStderr || stderrTail).slice(
                -STDERR_TAIL_BYTES,
            );
            // On the dominant failure mode (agent gives up, CLI exits 1) stderr
            // is empty and the only account of what happened is the CLI's own
            // result classification plus the agent's closing message.
            const assistantTextTail = assistantText
                ? assistantText.slice(-ASSISTANT_TEXT_TAIL_CHARS)
                : null;
            this.logger.error('AI writeback agent subprocess failed', {
                event: 'ai_writeback.run.agent_failed',
                sandboxId: sandbox.sandboxId,
                isResume,
                timedOut,
                runTimeoutMs: RUN_TIMEOUT_MS,
                exitCode,
                errorMessage: getErrorMessage(error),
                stderrTail: stderrSnippet || null,
                resultIsError: agentResult.isError,
                resultSubtype: agentResult.subtype,
                assistantTextTail,
                toolCounts,
            });
            Sentry.captureException(error, {
                tags: {
                    errorType: 'AiWritebackAgentSubprocessFailed',
                    timedOut: String(timedOut),
                    resultSubtype: agentResult.subtype ?? 'unknown',
                },
                extra: {
                    sandboxId: sandbox.sandboxId,
                    isResume,
                    runTimeoutMs: RUN_TIMEOUT_MS,
                    exitCode,
                    stderrTail: stderrSnippet,
                    resultIsError: agentResult.isError,
                    resultSubtype: agentResult.subtype,
                    assistantTextTail,
                    toolCounts,
                },
            });
            throw error;
        }
        // A final line may remain in the buffer if the command output didn't
        // end with a newline (common on timeouts/aborts) — try to parse it but
        // don't fail the run if it's truncated.
        if (buffer.trim()) {
            try {
                handleEvent(JSON.parse(buffer));
            } catch {
                this.logger.debug(
                    `AiWriteback: unparseable trailing claude line: ${buffer.slice(0, 200)}`,
                );
            }
            buffer = '';
        }
        this.logger.info('AI writeback agent CLI exited', {
            event: 'ai_writeback.run.agent_exited',
            sandboxId: sandbox.sandboxId,
            exitCode: result.exitCode,
            isResume,
        });

        await afterAgentRun();

        return {
            stdout: assistantText,
            exitCode: result.exitCode,
            usage: agentUsage,
        };
    }

    private async reportCompileTimings(sandbox: SandboxHandle): Promise<void> {
        try {
            const timings = await sandbox.commands.run(
                `cat ${COMPILE_TIMINGS_PATH} 2>/dev/null || true`,
                { cwd: CWD },
            );
            const runs = timings.stdout
                .split('\n')
                .map((line) => line.trim())
                .filter((line) => line.length > 0)
                .map((line) => {
                    const [ms, code] = line.split(/\s+/);
                    return { ms: Number(ms), exitCode: Number(code) };
                })
                .filter((run) => Number.isFinite(run.ms));
            if (runs.length > 0) {
                const compileTotalMs = runs.reduce(
                    (sum, run) => sum + run.ms,
                    0,
                );
                const compileFailures = runs.filter(
                    (run) => run.exitCode !== 0,
                ).length;
                this.logger.info(
                    `AI writeback compile timings (count=${
                        runs.length
                    }, total=${compileTotalMs}ms, runs=[${runs
                        .map((run) => run.ms)
                        .join(',')}]ms, failures=${compileFailures})`,
                    {
                        event: 'ai_writeback.run.compile',
                        sandboxId: sandbox.sandboxId,
                        compileCount: runs.length,
                        compileTotalMs,
                        compileMs: runs.map((run) => run.ms),
                        compileFailures,
                    },
                );
                runs.forEach((run) => {
                    this.prometheusMetrics?.observeAiWritebackCompileDuration(
                        run.ms,
                        run.exitCode === 0 ? 'success' : 'error',
                    );
                });
            }
        } catch (error) {
            this.logger.debug(
                `AiWriteback: failed to read compile timings: ${getErrorMessage(
                    error,
                )}`,
            );
        }
    }

    /**
     * Install the dbt compile wrapper, push the warehouse skill files, and reset
     * the compile-timings log — the in-sandbox prerequisites for a dbt-writeback
     * turn. Extracted as the `beforeAgentRun` hook of {@link dbtWritebackConfig}.
     */
    private async prepareDbtAgentRun(
        sandbox: SandboxHandle,
        turn: TurnContext,
    ): Promise<void> {
        // Install the compile wrapper. The agent runs ${COMPILE_WRAPPER_PATH}
        // (allowlisted) instead of `lightdash compile` directly, and the wrapper
        // drops secrets from the environment before exec'ing the real CLI — so a
        // malicious dbt model in the checkout cannot read them via Jinja
        // `env_var(...)` during the compile. The `unset` list is fixed (no
        // interpolation of untrusted input).
        const unsetFlags = COMPILE_STRIPPED_ENV_VARS.map(
            (name) => `-u ${name}`,
        ).join(' ');
        // Prepend the project's dbt-version venv bin to PATH so the bare `dbt`
        // the Lightdash CLI invokes resolves to the version the project is
        // configured to use (the image installs every supported version in its
        // own venv). `lightdash` still resolves via the inherited PATH. This is
        // the only place `dbt` runs — the agent is allowlisted to this wrapper.
        const dbtBin = dbtSandboxVenvBin(turn.dbtVersion);
        // Time each compile and append `<elapsedMs> <exitCode>` to a log we read
        // after the run. We drop `exec` (one extra shell frame) so the timing
        // can be recorded after the child returns; secrets are still stripped via
        // `env -u` for the compile child, so the security property is unchanged.
        await sandbox.files.write(
            COMPILE_WRAPPER_PATH,
            `#!/usr/bin/env bash\n` +
                `__ld_start=$(date +%s%3N)\n` +
                `env ${unsetFlags} PATH="${dbtBin}:$PATH" lightdash compile "$@"\n` +
                `__ld_code=$?\n` +
                `echo "$(( $(date +%s%3N) - __ld_start )) $__ld_code" >> ${COMPILE_TIMINGS_PATH}\n` +
                `exit $__ld_code\n`,
        );
        await sandbox.commands.run(`chmod +x ${COMPILE_WRAPPER_PATH}`);
        // Reset the timings log each turn — the sandbox filesystem persists across
        // pause/resume, so a resumed turn would otherwise double-count prior runs.
        await sandbox.files.write(COMPILE_TIMINGS_PATH, '');

        // Install dbt package dependencies (`dbt deps`) once per turn, before the
        // agent's first compile. A fresh clone has no `dbt_packages/`, so any
        // project with a non-empty `packages.yml` — a `local:` monorepo package or
        // an ordinary dbt-hub package — fails `lightdash compile`/`dbt ls` with
        // "Run dbt deps to install package dependencies". Run it here (not in the
        // compile wrapper, which is re-invoked on every compile within a turn — a
        // per-compile `deps` would be wasteful). Reuse the wrapper's `dbtBin` PATH
        // and secret-stripped env so a malicious dbt_project.yml can't read secrets
        // via Jinja `env_var(...)` during parse. Best-effort: `commands.run` throws
        // on a non-zero exit, so tolerate a deps failure (e.g. transient hub
        // fetch) — the agent's compile surfaces the same error if it truly can't
        // resolve, and we're no worse off than before this ran.
        try {
            await sandbox.commands.run(
                `env ${unsetFlags} PATH="${dbtBin}:$PATH" dbt deps --project-dir ${quoteShellArgument(
                    `${CWD}/${turn.gitConnection.projectSubPath}`,
                )}`,
            );
            // `dbt deps` rewrites `<projectSubPath>/package-lock.yml` — and the
            // sandbox dbt version usually differs from the one that generated the
            // committed lockfile, so it reformats it / bumps its sha1_hash even
            // when nothing actually changed. That's pure noise in a
            // metadata-writeback PR, so restore the committed lockfile — or drop
            // it entirely when deps created one the repo didn't track. Either way
            // `dbt_packages/` stays installed, so compile is unaffected.
            const lockfile = `${turn.gitConnection.projectSubPath}/package-lock.yml`;
            await sandbox.commands.run(
                `git -C ${CWD} checkout -- ${quoteShellArgument(
                    lockfile,
                )} 2>/dev/null || rm -f ${quoteShellArgument(
                    `${CWD}/${lockfile}`,
                )}`,
            );
        } catch (error) {
            this.logger.warn(
                `AiWriteback: 'dbt deps' failed (continuing; compile will surface any unresolved packages): ${getErrorMessage(
                    error,
                )} (sandboxId=${sandbox.sandboxId})`,
            );
        }

        await this.prepareWarehouseSkills(sandbox, turn);
    }

    private async prepareWarehouseSkills(
        sandbox: SandboxHandle,
        turn: TurnContext,
    ): Promise<void> {
        // Push the warehouse skill files alongside the prompts. `shared.md`
        // always; the dialect file only when one exists for this warehouse.
        // The system prompt points the agent here before any `type:`/SQL edit.
        const skills = await loadWarehouseSkills(
            warehouseTypeToSkillKey(turn.warehouseType),
        );
        await sandbox.files.write(SHARED_SKILL_PATH, skills.shared);
        if (skills.warehouse !== null) {
            await sandbox.files.write(WAREHOUSE_SKILL_PATH, skills.warehouse);
        }
    }

    /**
     * Build the dbt-writeback {@link CodingAgentConfig}: the dbt E2B template,
     * the full {@link ALLOWED_TOOLS} (incl. the compile wrapper), the dbt repo
     * context + profiles + warehouse-aware system prompt, and the compile
     * wrapper / timings hooks. This is the specialization {@link run} uses.
     */
    private dbtWritebackConfig(): CodingAgentConfig {
        return {
            mode: 'dbt-writeback',
            // Provider-aware writeback template (E2B template ref on e2b, the
            // Docker image on docker) — the same resolution the rest of the
            // sandbox lifecycle uses.
            resolveTemplateRef: () => this.getSandboxTemplateRef(),
            buildAgentSetup: async ({ sandbox, turn, repository }) => {
                const repoContext = await this.gatherRepoContext(
                    sandbox,
                    turn.gitConnection.projectSubPath,
                );
                if (
                    (turn.gitConnection.provider ===
                        PullRequestProvider.GITHUB ||
                        turn.gitConnection.provider ===
                            PullRequestProvider.BITBUCKET) &&
                    turn.gitConnection.semanticLayer === 'lightdash'
                ) {
                    return {
                        systemPrompt: buildNativeSystemPrompt(
                            turn.gitConnection.projectSubPath,
                            {
                                projectName: turn.projectName,
                                repository,
                                repoContext,
                                warehouseType: turn.warehouseType,
                                hasWarehouseSkill:
                                    warehouseTypeToSkillKey(
                                        turn.warehouseType,
                                    ) !== null,
                            },
                        ),
                        repoContext,
                        allowedTools: NATIVE_ALLOWED_TOOLS,
                        disallowedTools:
                            turn.gitConnection.provider ===
                            PullRequestProvider.BITBUCKET
                                ? [
                                      NATIVE_DISALLOWED_TOOLS,
                                      ...['Edit', 'Write'].map(
                                          (tool) => `${tool}(/${CWD}/.git/**)`,
                                      ),
                                  ].join(',')
                                : NATIVE_DISALLOWED_TOOLS,
                        addDirs: ['/tmp', SKILLS_DIR, CLAUDE_SKILLS_DIR],
                        model: CLAUDE_MODEL,
                    };
                }
                // Stage a credential-free profiles copy host-side so the agent
                // doesn't burn turns discovering profiles.yml and hand-stripping
                // Jinja (mkdir + cp + edit). Deterministic string work — no
                // reason to spend LLM round-trips on it.
                const profilesStaged = await this.prepareProfiles(
                    sandbox,
                    turn.gitConnection.projectSubPath,
                );
                const skillKey = warehouseTypeToSkillKey(turn.warehouseType);
                const systemPrompt = buildSystemPrompt(
                    turn.gitConnection.projectSubPath,
                    {
                        projectName: turn.projectName,
                        repository,
                        repoContext,
                        warehouseType: turn.warehouseType,
                        hasWarehouseSkill: skillKey !== null,
                        profilesStaged,
                    },
                );
                return {
                    systemPrompt,
                    repoContext,
                    allowedTools: ALLOWED_TOOLS,
                    disallowedTools:
                        turn.gitConnection.provider ===
                        PullRequestProvider.BITBUCKET
                            ? ['Read', 'Grep', 'Edit', 'Write']
                                  .map((tool) => `${tool}(/${CWD}/.git/**)`)
                                  .join(',')
                            : undefined,
                    addDirs: ['/tmp', SKILLS_DIR, CLAUDE_SKILLS_DIR],
                    model: CLAUDE_MODEL,
                };
            },
            beforeAgentRun: (sandbox, turn) =>
                (turn.gitConnection.provider === PullRequestProvider.GITHUB ||
                    turn.gitConnection.provider ===
                        PullRequestProvider.BITBUCKET) &&
                turn.gitConnection.semanticLayer === 'lightdash'
                    ? this.prepareWarehouseSkills(sandbox, turn)
                    : this.prepareDbtAgentRun(sandbox, turn),
            afterAgentRun: (sandbox) => this.reportCompileTimings(sandbox),
        };
    }

    /** Whether a save on this chat thread is still opening or updating its pull request. */
    async hasRunInProgress(aiThreadUuid: string): Promise<boolean> {
        const runs =
            await this.aiWritebackRunModel.listInProgressByAiThreadUuid(
                aiThreadUuid,
            );
        return runs.length > 0;
    }

    /**
     * Read-only: the pull requests (workstreams) a chat thread has opened with
     * the coding agent, newest first, optionally scoped to one repo. Backs the
     * `listWorkstreams` tool so the agent can route a follow-up to an existing PR
     * or decide to open a new one. Returns [] for a thread that has none.
     */
    async listWorkstreams(args: {
        aiThreadUuid: string | undefined;
        projectUuid: string;
        repoTarget: string | null;
    }): Promise<AiWritebackWorkstreams> {
        if (!args.aiThreadUuid) {
            return { workstreams: [], pendingStartedAt: [], otherThreads: [] };
        }
        const [own, pending, others] = await Promise.all([
            this.aiWritebackThreadModel.listByAiThreadUuid(
                args.aiThreadUuid,
                args.repoTarget,
            ),
            this.aiWritebackRunModel.listInProgressByAiThreadUuid(
                args.aiThreadUuid,
            ),
            this.aiWritebackThreadModel.listByProjectUuidExcludingThread(
                args.projectUuid,
                args.aiThreadUuid,
                args.repoTarget,
            ),
        ]);
        const toWorkstream = (row: AiWritebackWorkstreamRow) => ({
            repository: `${row.owner}/${row.repo}`,
            provider: row.provider,
            prUrl: row.pr_url,
            prNumber: row.pr_number,
            summary: row.summary,
        });
        return {
            workstreams: own.map(toWorkstream),
            pendingStartedAt: pending.map((run) => run.created_at),
            otherThreads: others.map(toWorkstream),
        };
    }

    /**
     * Translate the agent's effect on the working tree into the right
     * pull/merge request side-effect (delegated to the resolved provider) and
     * decide whether the sandbox should outlive this turn. Three branches, no
     * nesting:
     *
     * 1. No changes — nothing to push. Existing request (if any) is the answer;
     *    keep the sandbox warm only when resuming.
     * 2. Resume or adopted + changes — land onto the checked-out branch and
     *    refresh the existing request.
     * 3. Fresh + changes — branch, land, open a new request; persist the
     *    conversation row if the caller supplied an `aiThreadUuid`.
     */
    private async applyAgentChanges({
        sandbox,
        sandboxUuid,
        installation,
        hasChanges,
        adoptedPr,
        turn,
        user,
        projectUuid,
        aiThreadUuid,
        setStage,
        prTitle,
        prDescription,
        prSummary,
        workstream,
        assertStagedChangesAllowed,
        assertPublishAllowed,
    }: {
        sandbox: SandboxHandle;
        sandboxUuid: string;
        installation: GitInstallation;
        hasChanges: boolean;
        adoptedPr: AdoptedPullRequest | null;
        turn: TurnContext;
        user: SessionUser;
        projectUuid: string;
        aiThreadUuid: string | undefined;
        setStage: SetStage;
        prTitle: string | null;
        prDescription: string | null;
        prSummary: string | null;
        workstream: CodingAgentConfig['mode'];
        assertStagedChangesAllowed: (() => Promise<void>) | null;
        assertPublishAllowed: (() => Promise<void>) | null;
    }): Promise<AppliedChanges> {
        if (!hasChanges) {
            this.logger.info(
                `AiWriteback: no file changes — skipping PR (sandboxId=${sandbox.sandboxId})`,
            );
            return {
                prUrl: turn.existingRow?.pr_url ?? adoptedPr?.prUrl ?? null,
                prCreated: false,
                pauseOnExit: turn.isResume,
                // No file changes this turn → no commit to pin the card to.
                commitSha: null,
                additions: null,
                deletions: null,
            };
        }

        // Resume or pasted-link adoption: land onto the existing request's
        // branch (the sandbox is already on it) and refresh its title/body.
        if (turn.existingRow || adoptedPr) {
            const targetPrUrl = turn.existingRow?.pr_url ?? adoptedPr?.prUrl;
            if (!targetPrUrl) {
                throw new ParameterError(
                    'Cannot update pull request: the writeback thread is not linked to a pull request',
                );
            }
            const { commitSha, additions, deletions } =
                await turn.provider.updatePullRequest({
                    sandbox,
                    connection: turn.gitConnection,
                    installation,
                    prUrl: targetPrUrl,
                    title: await this.resolvePrTitle(sandbox, prTitle, true),
                    description: await this.resolvePrDescription(
                        sandbox,
                        prDescription,
                        true,
                    ),
                    user,
                    setStage,
                    assertStagedChangesAllowed,
                    assertPublishAllowed,
                });
            this.logger.info(
                `AiWriteback: updated PR ${targetPrUrl} (sandboxId=${sandbox.sandboxId})`,
            );

            // A pasted PR has no thread row yet — record it so the project's
            // "Pull requests" view lists it and later turns resume in place.
            if (adoptedPr) {
                await this.recordWritebackPullRequest({
                    turn,
                    projectUuid,
                    user,
                    aiThreadUuid,
                    sandboxUuid,
                    prUrl: targetPrUrl,
                    summary: prSummary,
                    workstream,
                });
            }

            return {
                prUrl: targetPrUrl,
                prCreated: false,
                pauseOnExit: turn.existingRow
                    ? true
                    : aiThreadUuid !== undefined,
                commitSha,
                additions,
                deletions,
            };
        }

        const { prUrl, commitSha, additions, deletions } =
            await turn.provider.openPullRequest({
                sandbox,
                connection: turn.gitConnection,
                installation,
                title: await this.resolvePrTitle(sandbox, prTitle, false),
                description: await this.resolvePrDescription(
                    sandbox,
                    prDescription,
                    false,
                ),
                user,
                setStage,
                assertStagedChangesAllowed,
                assertPublishAllowed,
            });
        this.logger.info(
            `AiWriteback: opened PR ${prUrl} (sandboxId=${sandbox.sandboxId})`,
        );

        await this.recordWritebackPullRequest({
            turn,
            projectUuid,
            user,
            aiThreadUuid,
            sandboxUuid,
            prUrl,
            summary: prSummary,
            workstream,
        });

        return {
            prUrl,
            prCreated: true,
            pauseOnExit: aiThreadUuid !== undefined,
            commitSha,
            additions,
            deletions,
        };
    }

    /**
     * Resolve the request title. Prefer the structured-output value parsed from
     * the agent's stdout; fall back to the file-based channel (and finally a
     * generic default) only when the agent failed to emit the structured block.
     * Provider-independent, so the provider receives a final string.
     */
    private resolvePrTitle(
        sandbox: SandboxHandle,
        prTitle: string | null,
        isUpdate: boolean,
    ): Promise<string> {
        if (prTitle !== null) return Promise.resolve(prTitle);
        return this.resolvePrMetadata(
            sandbox,
            PR_TITLE_PATH,
            isUpdate ? 'AI writeback follow-up' : 'AI writeback changes',
        );
    }

    private resolvePrDescription(
        sandbox: SandboxHandle,
        prDescription: string | null,
        isUpdate: boolean,
    ): Promise<string> {
        if (prDescription !== null) return Promise.resolve(prDescription);
        return this.resolvePrMetadata(
            sandbox,
            PR_DESCRIPTION_PATH,
            isUpdate
                ? 'Follow-up changes from the Lightdash AI writeback agent.'
                : 'Changes generated by the Lightdash AI writeback agent.',
        );
    }

    // Record the PR in the project's "Pull requests" view and link it to the
    // thread so later turns resume in place. findOrCreate dedupes an adopted PR.
    private async recordWritebackPullRequest({
        turn,
        projectUuid,
        user,
        aiThreadUuid,
        sandboxUuid,
        prUrl,
        summary,
        workstream,
    }: {
        turn: TurnContext;
        projectUuid: string;
        user: SessionUser;
        aiThreadUuid: string | undefined;
        sandboxUuid: string;
        prUrl: string;
        summary: string | null;
        workstream: CodingAgentConfig['mode'];
    }): Promise<void> {
        const pullRequest = await this.pullRequestsModel.findOrCreate({
            organizationUuid: turn.organizationUuid,
            projectUuid,
            createdByUserUuid: user.userUuid,
            provider: turn.provider.provider,
            source: PullRequestSource.AI_AGENT,
            owner: turn.gitConnection.owner,
            repo: turn.gitConnection.repo,
            prNumber: parsePullNumber(prUrl),
            prUrl,
            summary,
        });

        if (aiThreadUuid) {
            await this.aiWritebackThreadModel.create({
                aiThreadUuid,
                sandboxUuid,
                pullRequestUuid: pullRequest.pullRequestUuid,
                // Bind the thread to the source it targeted so every resume
                // re-resolves to the same repo — one thread, one PR.
                projectDbtSourceUuid: turn.projectDbtSourceUuid,
                // Record the repo so a thread can resume its latest PR per repo.
                targetRepo: `${turn.gitConnection.owner}/${turn.gitConnection.repo}`,
                workstream,
            });
        }
    }

    /**
     * Final sandbox disposition. Suspend (snapshot + pause/destroy) to preserve
     * it for the next turn, or destroy (with a soft-fail log) to free resources
     * and GC the snapshot for non-resumable runs.
     */
    private async releaseSandbox(
        sandboxUuid: string,
        sandbox: SandboxHandle,
        shouldPause: boolean,
        projectUuid: string,
    ): Promise<void> {
        if (shouldPause) {
            await this.suspendSandbox(sandboxUuid, sandbox, projectUuid);
            return;
        }
        // destroy() is a no-op if the sandbox is already gone and never throws
        // for that, but guard the whole call so cleanup can't fail the run.
        try {
            await this.getSandboxManager().destroy({
                sandboxUuid,
                handle: sandbox,
            });
        } catch (error) {
            this.logger.warn(
                `AiWriteback: failed to destroy sandbox ${sandbox.sandboxId}: ${getErrorMessage(
                    error,
                )}`,
            );
        }
    }
}
