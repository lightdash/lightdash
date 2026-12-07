import { subject } from '@casl/ability';
import {
    applyProjectContextWriteback,
    DbtProjectType,
    FeatureFlags,
    ForbiddenError,
    loadProjectContextFile,
    NotFoundError,
    ParameterError,
    ParseError,
    persistedAiAgentJudgeProjectContextEntrySchema,
    RequestMethod,
    type AiAgentJudgeProjectContextEntry,
    type DbtProjectConfig,
    type SessionUser,
} from '@lightdash/common';
import { createHash } from 'crypto';
import {
    createBranch,
    createPullRequest,
    createSignedCommitOnBranch,
    getFileContent,
    getInstallationToken,
    getLastCommit,
} from '../../../clients/github/Github';
import type { AgentActionLogModel } from '../../../models/AgentActionLogModel';
import type { FeatureFlagModel } from '../../../models/FeatureFlagModel/FeatureFlagModel';
import type { GithubAppInstallationsModel } from '../../../models/GithubAppInstallations/GithubAppInstallationsModel';
import type { ProjectDbtSourcesModel } from '../../../models/ProjectDbtSourcesModel';
import type { ProjectModel } from '../../../models/ProjectModel/ProjectModel';
import { getContentWriteAgentIdentity } from '../../../services/AiAccessService/agentExecutionContext';
import {
    logAgentContentWrite,
    recordAgentRefusal,
} from '../../../services/AiAccessService/logAgentContentWrite';
import { BaseService } from '../../../services/BaseService';
import type { ProjectService } from '../../../services/ProjectService/ProjectService';
import type { ProjectContextModel } from '../../models/ProjectContextModel';

// The living document is a sibling of lightdash.config.yml inside the dbt
// project directory, so it travels with the project's other Lightdash metadata.
const PROJECT_CONTEXT_FILE_NAME = 'lightdash.project_context.yml';

// Resolve the repo-relative path for the GitHub contents API: strip a leading
// "./" or "/" and a trailing slash from project_sub_path, then prefix the file
// name. project_sub_path "/" (repo root) yields the bare file name.
export const projectContextFilePath = (projectSubPath: string): string => {
    const trimmed = projectSubPath
        .trim()
        .replace(/^\.?\/+/, '')
        .replace(/\/+$/, '');
    return trimmed === ''
        ? PROJECT_CONTEXT_FILE_NAME
        : `${trimmed}/${PROJECT_CONTEXT_FILE_NAME}`;
};

export type ProjectContextIngestResult =
    | { ingested: true; entryCount: number }
    | { ingested: false; reason: string };

export type ProjectContextWritebackResult = {
    prUrl: string;
    prNumber: number;
    owner: string;
    repo: string;
    op: 'create' | 'update';
    entryId: string;
};

type GithubAccess = {
    owner: string;
    repo: string;
    branch: string;
    projectSubPath: string;
    installationId: string;
    token: string;
};

type SourceCodeAction = 'view' | 'manage';

type ProjectContextServiceDeps = {
    agentActionLogModel: AgentActionLogModel;
    projectModel: ProjectModel;
    githubAppInstallationsModel: GithubAppInstallationsModel;
    projectContextModel: ProjectContextModel;
    featureFlagModel: Pick<FeatureFlagModel, 'get'>;
    projectDbtSourcesModel: Pick<
        ProjectDbtSourcesModel,
        'hasServerCompiledSources'
    >;
    scheduleCompileProject: ProjectService['scheduleCompileProject'];
};

const parseWritebackEntry = (entry: AiAgentJudgeProjectContextEntry) => {
    const result =
        persistedAiAgentJudgeProjectContextEntrySchema.safeParse(entry);
    if (!result.success) {
        throw new ParseError(
            `Invalid project context writeback entry: ${result.error.message}`,
        );
    }
    return result.data;
};

export class ProjectContextService extends BaseService {
    private readonly agentActionLogModel: AgentActionLogModel;
    private readonly projectModel: ProjectModel;

    private readonly githubAppInstallationsModel: GithubAppInstallationsModel;

    private readonly projectContextModel: ProjectContextModel;

    private readonly featureFlagModel: ProjectContextServiceDeps['featureFlagModel'];

    private readonly projectDbtSourcesModel: ProjectContextServiceDeps['projectDbtSourcesModel'];

    private readonly scheduleCompileProject: ProjectContextServiceDeps['scheduleCompileProject'];

    constructor(deps: ProjectContextServiceDeps) {
        super();
        this.agentActionLogModel = deps.agentActionLogModel;
        this.projectModel = deps.projectModel;
        this.githubAppInstallationsModel = deps.githubAppInstallationsModel;
        this.projectContextModel = deps.projectContextModel;
        this.featureFlagModel = deps.featureFlagModel;
        this.projectDbtSourcesModel = deps.projectDbtSourcesModel;
        this.scheduleCompileProject = deps.scheduleCompileProject;
    }

    private static resolveGithubConnection(connection: DbtProjectConfig): {
        owner: string;
        repo: string;
        branch: string;
        projectSubPath: string;
    } | null {
        if (connection.type !== DbtProjectType.GITHUB) {
            return null;
        }
        const [owner, repo] = connection.repository.split('/');
        if (!owner || !repo) {
            return null;
        }
        return {
            owner,
            repo,
            branch: connection.branch,
            projectSubPath: connection.project_sub_path,
        };
    }

    private async resolveGithubAccess(
        user: SessionUser,
        projectUuid: string,
        action: SourceCodeAction,
    ): Promise<GithubAccess | null> {
        const project = await this.projectModel.get(projectUuid);
        const auditedAbility = this.createAuditedAbility(user);
        const sourceCodeSubject = subject('SourceCode', {
            organizationUuid: project.organizationUuid,
            projectUuid,
            ...(action === 'manage' ? { isProtectedBranch: false } : {}),
        });
        if (auditedAbility.cannot(action, sourceCodeSubject)) {
            const error = new ForbiddenError();
            await recordAgentRefusal({
                model: this.agentActionLogModel,
                userUuid: user.userUuid,
                organizationUuid: project.organizationUuid,
                projectUuid,
                objectType: 'project_context',
                objectUuid: projectUuid,
                action: action === 'manage' ? 'update' : 'read',
                policyLayer: 'writeback_policy',
                reasonCode:
                    action === 'manage'
                        ? 'source_code_manage_forbidden'
                        : 'source_code_view_forbidden',
                error,
            });
            throw error;
        }

        const connection = ProjectContextService.resolveGithubConnection(
            project.dbtConnection,
        );
        if (!connection) {
            return null;
        }
        const installationId =
            await this.githubAppInstallationsModel.findInstallationId(
                project.organizationUuid,
            );
        if (!installationId) {
            return null;
        }
        const token = await getInstallationToken(installationId);
        return { ...connection, installationId, token };
    }

    private async assertCanIngestProjectContext(
        user: SessionUser,
        projectUuid: string,
    ): Promise<string> {
        const { organizationUuid, type } =
            await this.projectModel.getSummary(projectUuid);
        const auditedAbility = this.createAuditedAbility(user);

        if (
            auditedAbility.cannot(
                'manage',
                subject('CompileProject', {
                    organizationUuid,
                    projectUuid,
                    type,
                }),
            )
        ) {
            throw new ForbiddenError();
        }
        return organizationUuid;
    }

    /**
     * Fetch lightdash.project_context.yml from the project's GitHub repo, parse
     * it, and replace the cached entries. Degrades to a no-op (never throws) when
     * the project isn't GitHub-backed or the org hasn't installed the GitHub App.
     * A missing file clears the cache (the file is the source of truth); a
     * transient GitHub error or a parse error is surfaced without wiping entries.
     */
    async ingestProjectContext(
        user: SessionUser,
        projectUuid: string,
    ): Promise<ProjectContextIngestResult> {
        const organizationUuid = await this.assertCanIngestProjectContext(
            user,
            projectUuid,
        );

        const access = await this.resolveGithubAccess(
            user,
            projectUuid,
            'view',
        );
        if (!access) {
            return { ingested: false, reason: 'no_github_access' };
        }
        const { enabled } = await this.featureFlagModel.get({
            featureFlagId: FeatureFlags.IndividualDbtSourceCompile,
            user: { userUuid: user.userUuid, organizationUuid },
        });
        if (
            enabled &&
            (await this.projectDbtSourcesModel.hasServerCompiledSources(
                projectUuid,
            ))
        ) {
            await this.scheduleCompileProject(
                user,
                projectUuid,
                RequestMethod.BACKEND,
            );
            return { ingested: false, reason: 'refresh_queued' };
        }
        const fileName = projectContextFilePath(access.projectSubPath);

        let content: string;
        try {
            ({ content } = await getFileContent({
                fileName,
                owner: access.owner,
                repo: access.repo,
                branch: access.branch,
                installationId: access.installationId,
                token: access.token,
            }));
        } catch (error) {
            if (error instanceof NotFoundError) {
                // File removed (or never added): clear the cache.
                await this.projectContextModel.replaceEntriesForProject(
                    projectUuid,
                    [],
                );
                return { ingested: true, entryCount: 0 };
            }
            throw error;
        }

        const entries = loadProjectContextFile(content);
        await this.projectContextModel.replaceEntriesForProject(
            projectUuid,
            entries,
        );
        return { ingested: true, entryCount: entries.length };
    }

    /**
     * Deterministic GitHub-API writeback for a judge-emitted project_context
     * entry: fetch the current file, apply the entry by id, and open a PR on a
     * fresh branch. No sandbox (distinct from the semantic_layer strategy).
     * `branchTimestamp` keys the PR branch name (caller supplies it so the
     * method stays free of wall-clock reads).
     */
    /**
     * Compute the file change a writeback would make, without opening a PR.
     * Fetches the current file and applies the entry deterministically, so the
     * caller can show a before/after diff before committing to the PR.
     */
    async previewWriteback(args: {
        user: SessionUser;
        projectUuid: string;
        entry: AiAgentJudgeProjectContextEntry;
    }): Promise<{
        fileName: string;
        before: string;
        after: string;
        op: 'create' | 'update';
        entryId: string;
        upgradesFileToV2: boolean;
    }> {
        const entry = parseWritebackEntry(args.entry);
        const access = await this.resolveGithubAccess(
            args.user,
            args.projectUuid,
            'view',
        );
        if (!access) {
            throw new NotFoundError(
                'Project is not connected to GitHub or the GitHub App is not installed',
            );
        }
        const fileName = projectContextFilePath(access.projectSubPath);

        let before = '';
        try {
            const file = await getFileContent({
                fileName,
                owner: access.owner,
                repo: access.repo,
                branch: access.branch,
                installationId: access.installationId,
                token: access.token,
            });
            before = file.content;
        } catch (error) {
            if (!(error instanceof NotFoundError)) {
                throw error;
            }
        }

        const {
            content: after,
            entryId,
            op,
            upgradesFileToV2,
        } = applyProjectContextWriteback(before, entry);
        return { fileName, before, after, op, entryId, upgradesFileToV2 };
    }

    async writebackEntry(args: {
        assertPublishAllowed?: (() => Promise<void>) | null;
        user: SessionUser;
        projectUuid: string;
        dbtSourceUuid?: string;
        entry: AiAgentJudgeProjectContextEntry;
        branchTimestamp: number;
        // The agent thread that motivated this entry, linked from the PR body
        // so a reviewer can trace it back. Null when the source is unknown.
        sourceThread: {
            threadUrl: string;
            promptUuid: string;
            threadUuid: string;
        } | null;
    }): Promise<ProjectContextWritebackResult> {
        const entry = parseWritebackEntry(args.entry);
        if (args.dbtSourceUuid) {
            const identity = await this.projectModel.getDbtSourceIdentity(
                args.projectUuid,
            );
            if (args.dbtSourceUuid !== identity.dbtSourceUuid) {
                throw new ParameterError(
                    'Project context writeback currently supports only the primary dbt source',
                );
            }
        }
        const access = await this.resolveGithubAccess(
            args.user,
            args.projectUuid,
            'manage',
        );
        if (!access) {
            throw new NotFoundError(
                'Project is not connected to GitHub or the GitHub App is not installed',
            );
        }
        const { owner, repo, branch, installationId, token } = access;
        const fileName = projectContextFilePath(access.projectSubPath);

        let existingContent = '';
        try {
            const file = await getFileContent({
                fileName,
                owner,
                repo,
                branch,
                installationId,
                token,
            });
            existingContent = file.content;
        } catch (error) {
            if (!(error instanceof NotFoundError)) {
                throw error;
            }
        }

        const {
            content: serialized,
            entryId,
            op,
        } = applyProjectContextWriteback(existingContent, entry);

        const lastCommit = await getLastCommit({
            owner,
            repo,
            branch,
            installationId,
            token,
        });
        // Entry IDs may be derived from an entire context paragraph. Keep the
        // GitHub ref below its 255-byte limit without changing the persisted ID
        // or making entries with a shared long prefix target the same branch.
        const branchEntryId =
            Buffer.byteLength(entryId, 'utf8') > 160
                ? createHash('sha256').update(entryId).digest('hex')
                : entryId;
        const headBranch = `lightdash-project-context/${branchEntryId}-${args.branchTimestamp}`;
        if (args.assertPublishAllowed) await args.assertPublishAllowed();
        await createBranch({
            owner,
            repo,
            sha: lastCommit.sha,
            branch: headBranch,
            installationId,
            token,
        });

        const commitMessage = `${
            op === 'create' ? 'Add' : 'Update'
        } project context: ${entryId}`;
        // Reuse the writeback infra's signed-commit helper (GitHub GraphQL
        // createCommitOnBranch) so the commit is server-side "Verified", like
        // the semantic_layer writeback — a single addition overwrites the file
        // whether it already exists or not.
        if (args.assertPublishAllowed) await args.assertPublishAllowed();
        await createSignedCommitOnBranch({
            owner,
            repo,
            branch: headBranch,
            expectedHeadOid: lastCommit.sha,
            headline: commitMessage,
            body: '',
            fileChanges: {
                additions: [
                    {
                        path: fileName,
                        contents: Buffer.from(serialized, 'utf-8').toString(
                            'base64',
                        ),
                    },
                ],
                deletions: [],
            },
            installationId,
            token,
        });

        await logAgentContentWrite({
            model: this.agentActionLogModel,
            agentIdentity: getContentWriteAgentIdentity({
                userUuid: args.user.userUuid,
                organizationUuid: args.user.organizationUuid,
            }),
            projectUuid: args.projectUuid,
            objectType: 'project_context',
            objectUuid: args.projectUuid,
            versionUuid: null,
            action: 'update',
        });

        const bodyLines = [
            `This PR ${
                op === 'create' ? 'adds a new' : 'updates an'
            } project context entry from an AI agent review finding.`,
            `- id: \`${entryId}\``,
            `- kind: \`${entry.kind}\``,
            '',
            entry.content,
        ];
        if (args.sourceThread) {
            bodyLines.push(
                '',
                '---',
                `[View the agent thread that motivated this entry](${args.sourceThread.threadUrl}) (prompt \`${args.sourceThread.promptUuid}\`).`,
            );
        }

        if (args.assertPublishAllowed) await args.assertPublishAllowed();
        const pr = await createPullRequest({
            owner,
            repo,
            title: commitMessage,
            body: bodyLines.join('\n'),
            head: headBranch,
            base: branch,
            installationId,
            token,
        });

        return {
            prUrl: pr.html_url,
            prNumber: pr.number,
            owner,
            repo,
            op,
            entryId,
        };
    }
}
