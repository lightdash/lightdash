import { Ability } from '@casl/ability';
import {
    DBFieldTypes,
    DbtProjectType,
    DimensionType,
    ExploreType,
    FeatureFlags,
    FieldImpactSeverity,
    ForbiddenError,
    isExploreError,
    JobStatusType,
    MetricType,
    NotFoundError,
    ParameterError,
    ParseError,
    ProjectType,
    SupportedDbtAdapter,
    upsertProjectContextEntries,
    ValidationErrorType,
    ValidationSourceType,
    WarehouseTypes,
    type CompileSemanticStudioBranchPayload,
    type CreateValidation,
    type Explore,
    type ExploreError,
    type LightdashModelFragment,
    type PossibleAbilities,
    type Project,
    type ProjectContextEntry,
    type SemanticLayerModelChange,
    type SemanticStudioWorkspace,
    type SemanticStudioWorkspacePullRequestState,
    type SessionUser,
} from '@lightdash/common';
import { type Knex } from 'knex';
import { Readable } from 'node:stream';
import { stringify } from 'yaml';
import { user } from '../../../services/ProjectService/ProjectService.mock';
import {
    ModelDocumentsChangedError,
    type ChangeSet,
    type DraftImpactCheck,
    type OtherDrafter,
    type ProjectModelDocumentModel,
    type StoredDraftChange,
} from '../../models/ProjectModelDocumentModel';
import { findDbtDraftExplores, saveDbtTryOut } from './dbtTryOut';
import {
    SemanticStudioService,
    type SemanticStudioServiceArguments,
} from './SemanticStudioService';

const ORGANIZATION_UUID = '00000000-0000-0000-0000-000000000001';
const PROJECT_UUID = '00000000-0000-0000-0000-000000000002';
// The models are mocked, so nothing reads the transaction they are handed.
const TRX = {} as Knex.Transaction;
const USER_UUID = '00000000-0000-0000-0000-000000000003';

const orders = `type: model
name: orders
sql_from: public.orders
dimensions:
  - name: amount
    type: number
    sql: \${TABLE}.amount
  - name: customer_id
    type: number
    sql: \${TABLE}.customer_id
`;

const customers: LightdashModelFragment = {
    name: 'customers',
    sql_from: 'public.customers',
    dimensions: [
        { name: 'id', type: DimensionType.NUMBER, sql: '${TABLE}.id' },
    ],
};

const draftModel = (
    yaml: string | null,
    { remove = [], removeModel = false, name = 'orders' } = {} as {
        remove?: string[];
        removeModel?: boolean;
        name?: string;
    },
) => ({ name, yaml, remove, removeModel });

const REVENUE_YAML = `dimensions:
  - name: amount
    metrics:
      revenue:
        type: sum
`;

const OTHER_UUID = '00000000-0000-0000-0000-000000000004';
const DAY_MS = 24 * 60 * 60 * 1000;

const otherDrafter = ({
    name = 'Person A',
    lastActiveAt = new Date(),
    changes,
}: {
    name?: string;
    lastActiveAt?: Date;
    changes: ReturnType<typeof draftModel>[][];
}): OtherDrafter => ({
    userUuid: OTHER_UUID,
    name,
    models: [...new Set(changes.flat().map((model) => model.name))],
    lastActiveAt,
    changes: changes.map((models, index) => ({
        draftChangeUuid: `other-change-${index}`,
        workspaceUuid: 'other-workspace',
        models,
    })),
});

const withAbility = (
    rules: ConstructorParameters<typeof Ability<PossibleAbilities>>[0],
): SessionUser => ({
    ...user,
    userUuid: USER_UUID,
    ability: new Ability<PossibleAbilities>(rules),
});

const deployer = withAbility([
    { subject: 'DeployProject', action: 'manage' },
    { subject: 'Project', action: 'view' },
]);
const viewer = withAbility([]);
const projectAdmin = withAbility([
    { subject: 'DeployProject', action: 'manage' },
    { subject: 'Project', action: 'manage' },
]);
const repoWriter = withAbility([
    { subject: 'DeployProject', action: 'manage' },
    { subject: 'Project', action: 'view' },
    { subject: 'SourceCode', action: 'manage' },
]);
const PULL_REQUEST_URL = 'https://github.example/acme/analytics/pull/1';
const GITHUB_REPO = {
    type: DbtProjectType.GITHUB,
    authorization_method: 'installation_id',
    repository: 'acme/analytics',
    branch: 'main',
    project_sub_path: '/',
} as const;
const DBT_IN_GITHUB: Project['dbtConnection'] = GITHUB_REPO;
const MODELS_IN_GITHUB: Project['dbtConnection'] = {
    ...GITHUB_REPO,
    semanticLayer: 'lightdash',
};
const validationError = (name: string, error: string): CreateValidation => ({
    name,
    error,
    errorType: ValidationErrorType.Metric,
    projectUuid: PROJECT_UUID,
    chartUuid: undefined,
    fieldName: undefined,
    source: ValidationSourceType.Chart,
    chartName: name,
});
const validator = withAbility([
    { subject: 'DeployProject', action: 'manage' },
    { subject: 'Project', action: 'view' },
    { subject: 'Validation', action: 'manage' },
]);

const TRY_OUT_EXPLORE: ExploreError = {
    name: 'try_out',
    label: 'Try out',
    errors: [],
};

const BRANCH_EXPLORE: ExploreError = {
    name: 'branch_compiled',
    label: 'Branch compiled',
    errors: [],
};

const setup = ({
    stored = [{ name: 'orders', content: orders }],
    otherDrafters = [],
    inReview = [],
    baseContents = [],
    usedFields = [],
    publishedSince = new Map(),
    enabled = true,
    dbtConnection = { type: DbtProjectType.NONE },
    appInstalled = true,
    exploreTypes = [],
    rejectSql = null,
    rejectMetric = null,
    duplicated = [],
    changeSets = [],
    staleCommits = 0,
    validationFor = () => [],
    exploreSummaries = exploreTypes.map((type, index) => ({
        name: `explore_${index}`,
        type,
    })),
    liveContext = [],
    individualDbtSourceCompile = false,
    hasModelSources = false,
}: {
    stored?: { name: string; content: string; version?: number }[];
    otherDrafters?: OtherDrafter[];
    /** Changes sent as pull requests that are still open. */
    inReview?: {
        pullRequestUrl: string;
        models: ReturnType<typeof draftModel>[];
    }[];
    baseContents?: [string, string | null][];
    /** Field ids a saved chart reads. */
    usedFields?: string[];
    publishedSince?: Map<
        string,
        { by: string | null; at: Date; isYours: boolean }
    >;
    enabled?: boolean;
    /** A repository connection makes `stored` the models in that repository. */
    dbtConnection?: Project['dbtConnection'];
    appInstalled?: boolean;
    exploreTypes?: ExploreType[];
    rejectSql?: string | null;
    rejectMetric?: string | null;
    duplicated?: string[];
    changeSets?: ChangeSet[];
    /** How many commits find the documents changed before one succeeds. */
    staleCommits?: number;
    /** What saved content fails against these explores. */
    validationFor?: (
        explores: (Explore | ExploreError)[],
    ) => CreateValidation[];
    exploreSummaries?: {
        name: string;
        type?: ExploreType;
        baseTable?: string;
    }[];
    /** The project context agents read now. */
    liveContext?: ProjectContextEntry[];
    individualDbtSourceCompile?: boolean;
    hasModelSources?: boolean;
} = {}) => {
    let projectContext = liveContext;
    const upsertEntries = vi.fn(
        async (_projectUuid: string, entries: ProjectContextEntry[]) => {
            projectContext = upsertProjectContextEntries(
                projectContext,
                entries,
            );
            return projectContext;
        },
    );
    const track = vi.fn();
    const upsert = vi.fn(
        (
            _projectUuid: string,
            _documents: { name: string; content: string | null }[],
            _userUuid: string,
        ) => undefined,
    );
    let stale = staleCommits;
    const commitCalls: Parameters<
        ProjectModelDocumentModel['createChangeSet']
    >[0][] = [];
    const commit = async <T>(
        args: Parameters<ProjectModelDocumentModel['createChangeSet']>[0],
        deploy: (trx: typeof TRX) => Promise<T>,
    ) => {
        commitCalls.push(args);
        if (stale > 0) {
            stale -= 1;
            throw new ModelDocumentsChangedError();
        }
        // Stands in for the transaction: a throw here writes nothing.
        await args.withSettled?.(TRX);
        upsert(args.projectUuid, args.documents, args.userUuid);
        return { changeSetUuid: 'change-set', deployed: await deploy(TRX) };
    };
    const compileQuery = vi.fn(
        async ({
            body,
        }: {
            body: { metrics: string[]; dimensions: string[] };
        }) => {
            if (rejectMetric && body.metrics.includes(rejectMetric))
                throw new Error(
                    `Tried to reference a dimension from a metric on a table that is aggregated separately (${body.dimensions.join(', ')})`,
                );
            return { query: 'compiled metric query', compilationErrors: [] };
        },
    );
    const runSqlQuery = vi.fn(
        async (_user: SessionUser, _projectUuid: string, sql: string) => {
            if (rejectSql && sql.includes(rejectSql))
                throw new Error(`relation "${rejectSql}" does not exist`);
            if (sql.includes('duplicate_keys'))
                return {
                    fields: {},
                    rows: [
                        {
                            duplicate_keys: duplicated.some((column) =>
                                sql.includes(column),
                            )
                                ? 2
                                : 0,
                        },
                    ],
                };
            return { fields: {}, rows: [] };
        },
    );
    const setExplores = vi.fn(
        async (
            _user: SessionUser,
            _projectUuid: string,
            explores: (Explore | ExploreError)[],
        ) => ({
            exploreCount: explores.length,
            warnings: {
                warningCount: 0,
                warningExploreCount: 0,
                exploresWithWarnings: [],
            },
        }),
    );
    const findModelHistory = vi.fn(
        async (): Promise<Omit<SemanticLayerModelChange, 'replaced'>[]> => [],
    );
    const deleteCachedExplores = vi.fn(
        async (_projectUuid: string, _names: string[]) => undefined,
    );
    const drafts: StoredDraftChange[] = [];
    const requestedBases: [string, number][] = [];
    const settled: ('applied' | 'discarded')[] = [];
    const generateValidation = vi.fn(
        async (
            _projectUuid: string,
            explores: (Explore | ExploreError)[] | undefined,
            _targets?: unknown,
            _onlyExploresInArgs?: boolean,
            _chartExploreNames?: string[],
        ) => validationFor(explores ?? []),
    );
    let impactCheck: DraftImpactCheck | null = null;
    const recordedPullRequests: string[] = [];
    const analyzeFieldImpact = vi.fn(
        async (projectUuid: string, fieldId: string) => ({
            projectUuid,
            fieldId,
            fieldType: null,
            severity: FieldImpactSeverity.Safe,
            summary: {
                charts: usedFields.includes(fieldId) ? 1 : 0,
                dashboards: 0,
                dashboardFilterTargets: 0,
                metricTreeDependents: 0,
                scheduledDeliveries: 0,
            },
            charts: usedFields.includes(fieldId)
                ? [
                      {
                          uuid: 'chart-1',
                          name: 'Saved chart',
                          fieldType: DBFieldTypes.METRIC,
                          viewsCount: 0,
                          spaceUuid: 'space',
                          spaceName: 'Space',
                          dashboardUuid: null,
                          dashboardName: null,
                      },
                  ]
                : [],
            dashboards: [],
            dashboardFilterTargets: [],
            metricTreeDependents: [],
            scheduledDeliveries: [],
        }),
    );
    const openPullRequest = vi.fn(
        async (_args: {
            writes: Map<string, string | null>;
            title: string;
            body: string;
        }) => ({ url: PULL_REQUEST_URL }),
    );
    const updatePullRequest = vi.fn(
        async ({
            prUrl,
        }: {
            writes: Map<string, string | null>;
            prUrl: string;
        }): Promise<{ url: string } | null> => ({ url: prUrl }),
    );
    const queueImpactCheck = vi.fn(async () => undefined);
    const files = new Map<string, Buffer>();
    const mergePullRequest = vi.fn(async () => ({
        merged: true,
        sha: 'merge-sha',
        compileJobUuid: 'job-1',
    }));
    const scheduleCompileAfterMerge = vi.fn(async () => 'job-2');
    let activeWorkspace: { threadUuid: string; prUrl: string | null } | null =
        null;
    const unused = async (): Promise<never> => {
        throw new Error('not used in these tests');
    };
    const studioThreads = new Set<string>();
    /** The workspace each draft change was made in; a change missing here is from before workspaces. */
    const draftWorkspaces = new Map<string, string | null>();
    const workspaceOf = (threadUuid: string) => `workspace-${threadUuid}`;
    const startWorkspace = vi.fn(
        async (_owner: unknown, thread: { threadUuid: string }) => {
            activeWorkspace = { threadUuid: thread.threadUuid, prUrl: null };
            return workspaceOf(thread.threadUuid);
        },
    );
    const finishWorkspace = vi.fn(
        async (_owner: unknown, _workspaceUuid: string | null) => 1,
    );
    const findActive = async () =>
        activeWorkspace && {
            workspaceUuid: workspaceOf(activeWorkspace.threadUuid),
            projectUuid: PROJECT_UUID,
            name: 'A change',
            threadUuid: activeWorkspace.threadUuid,
            agentUuid: 'agent-studio',
            owner: { userUuid: USER_UUID, name: 'Someone' },
            isMine: true,
            isActive: true,
            pullRequest: activeWorkspace.prUrl
                ? { url: activeWorkspace.prUrl, state: null }
                : null,
            createdAt: new Date(),
            updatedAt: new Date(),
            finishedAt: null,
            publishedLive: false,
        };
    const workspaces: SemanticStudioWorkspace[] = [];
    const findInProject = async () => {
        const workspace = await findActive();
        return [...workspaces, ...(workspace ? [workspace] : [])];
    };
    const getPullRequestState = vi.fn(
        async (): Promise<SemanticStudioWorkspacePullRequestState | null> =>
            null,
    );
    const recordPullRequestState = vi.fn(
        async (
            _projectUuid: string,
            url: string,
            state: SemanticStudioWorkspacePullRequestState,
            finishes: boolean,
        ) => {
            let changed = activeWorkspace?.prUrl === url;
            for (const workspace of workspaces) {
                if (
                    workspace.pullRequest?.url === url &&
                    !workspace.finishedAt
                ) {
                    workspace.pullRequest.state = state;
                    workspace.finishedAt = new Date();
                    workspace.isActive = false;
                    changed = true;
                }
            }
            if (
                activeWorkspace?.prUrl === url &&
                state !== 'open' &&
                finishes
            ) {
                activeWorkspace = null;
            }
            return changed;
        },
    );
    const args: SemanticStudioServiceArguments = {
        analytics: { track },
        projectContextModel: {
            getDocument: async () => projectContext,
            upsertEntries,
        },
        aiWritebackService: {
            mergePullRequest,
            scheduleCompileAfterMerge,
        },
        workspaceModel: {
            listChanges: async () => [],
            create: unused,
            findActive,
            findStudioThread: async (_owner, threadUuid) =>
                studioThreads.has(threadUuid)
                    ? {
                          organizationUuid: ORGANIZATION_UUID,
                          agentUuid: null,
                          title: null,
                      }
                    : null,
            findInProject,
            findUnfinishedWithPullRequest: async (_projectUuid, prUrl) =>
                (await findInProject()).flatMap(
                    ({ workspaceUuid, owner, finishedAt, pullRequest }) =>
                        !finishedAt && pullRequest?.url === prUrl
                            ? [{ workspaceUuid, userUuid: owner.userUuid }]
                            : [],
                ),
            find: async (workspaceUuid, userUuid) =>
                workspaceUuid.startsWith('workspace-')
                    ? {
                          workspaceUuid,
                          projectUuid: PROJECT_UUID,
                          name: 'A change',
                          threadUuid: workspaceUuid.slice('workspace-'.length),
                          agentUuid: null,
                          owner: { userUuid: USER_UUID, name: 'Someone' },
                          isMine: userUuid === USER_UUID,
                          isActive: false,
                          pullRequest:
                              activeWorkspace?.prUrl &&
                              workspaceOf(activeWorkspace.threadUuid) ===
                                  workspaceUuid
                                  ? { url: activeWorkspace.prUrl, state: null }
                                  : null,
                          createdAt: new Date(),
                          updatedAt: new Date(),
                          finishedAt: null,
                          publishedLive: false,
                      }
                    : null,
            start: startWorkspace,
            activate: unused,
            leave: unused,
            rename: unused,
            finish: finishWorkspace,
            attachPullRequest: async (_owner, url) => {
                if (activeWorkspace) activeWorkspace.prUrl = url;
            },
            recordPullRequestState,
            deleteFinishedBranchCompiles: async () => undefined,
        },
        featureFlagModel: {
            get: async ({ featureFlagId }) =>
                featureFlagId === FeatureFlags.IndividualDbtSourceCompile
                    ? { id: featureFlagId, enabled: individualDbtSourceCompile }
                    : { id: 'semantic-studio-editing', enabled },
        },
        projectDbtSourcesModel: {
            hasSources: async () => hasModelSources,
            hasServerCompiledSources: async () => hasModelSources,
        },
        projectModel: {
            get: async () => ({
                projectUuid: PROJECT_UUID,
                organizationUuid: ORGANIZATION_UUID,
                upstreamProjectUuid: undefined,
                type: ProjectType.DEFAULT,
                name: 'Sales',
                createdByUserUuid: USER_UUID,
                dbtConnection,
            }),
            getAllExploreSummaries: async () => exploreSummaries,
            deleteCachedExplores,
        },
        projectModelDocumentModel: {
            findDocuments: async () =>
                stored.map((doc) => ({ version: 1, ...doc })),
            findDocumentsAt: async (_projectUuid, versions) => {
                requestedBases.push(...versions);
                return new Map(baseContents);
            },
            rebaseDraftChanges: async (_owner, model, version) => {
                // Live is always at version 1 here.
                if (version !== 1) return false;
                drafts.forEach((change, index) => {
                    drafts[index] = {
                        ...change,
                        baseVersions: {
                            ...change.baseVersions,
                            [model]: version,
                        },
                    };
                });
                return true;
            },
            createChangeSet: commit,
            findChangeSets: async (_projectUuid, uuids) =>
                changeSets.filter(({ changeSetUuid }) =>
                    uuids.includes(changeSetUuid),
                ),
            findModelHistory,
            findDraftChanges: async ({ workspaceUuid }) =>
                drafts.filter((change) => {
                    const madeIn =
                        draftWorkspaces.get(change.draftChangeUuid) ?? null;
                    return madeIn === workspaceUuid;
                }),
            findWorkspaceDraftChanges: async ({ workspaceUuid }) =>
                drafts.filter(
                    (change) =>
                        draftWorkspaces.get(change.draftChangeUuid) ===
                        workspaceUuid,
                ),
            findOtherDrafters: async () => otherDrafters,
            withPublishLock: async (_owner, publish) => publish(),
            findDraftState: async () => ({ versions: [], changes: [] }),
            swapDraftChanges: async (_owner, [first, second]) => {
                const a = drafts.findIndex(
                    (change) => change.draftChangeUuid === first,
                );
                const b = drafts.findIndex(
                    (change) => change.draftChangeUuid === second,
                );
                [drafts[a], drafts[b]] = [drafts[b], drafts[a]];
            },
            findPublishedSince: async () => publishedSince,
            findInReviewDraftChanges: async () => inReview,
            findSettledDraftChanges: async () => [],
            createCheckedOutDraftChange: async ({
                workspaceUuid,
                promptUuid,
                changeName,
                models,
                baseVersions,
                projectContextEntries,
            }) => {
                const draftChangeUuid = `draft-${drafts.length + 1}`;
                const started = !activeWorkspace;
                if (!activeWorkspace)
                    activeWorkspace = { threadUuid: 'first', prUrl: null };
                draftWorkspaces.set(
                    draftChangeUuid,
                    workspaceUuid ?? workspaceOf(activeWorkspace.threadUuid),
                );
                drafts.push({
                    draftChangeUuid,
                    promptUuid,
                    question: null,
                    createdAt: new Date(),
                    models,
                    baseVersions,
                    projectContextEntries,
                });
                const checkedOut =
                    workspaceUuid ?? workspaceOf(activeWorkspace.threadUuid);
                return {
                    draftChangeUuid,
                    workspaceUuid: checkedOut,
                    startedChange: started
                        ? { workspaceUuid: checkedOut, name: changeName }
                        : null,
                };
            },
            updateDraftChangeStatus: async ({
                drafts: selection,
                status,
                pullRequestUrl,
                withSettled,
            }) => {
                if (pullRequestUrl) recordedPullRequests.push(pullRequestUrl);
                const holds = (change: StoredDraftChange) =>
                    selection.changeUuids.includes(change.draftChangeUuid) &&
                    (selection.model === null ||
                        change.models.some(
                            ({ name }) => name === selection.model,
                        ));
                const settling = drafts.filter(holds);
                // Runs before anything settles, so a throw leaves the draft as it was.
                await withSettled?.(TRX, settling.length);
                const kept = drafts.flatMap((change) => {
                    if (!holds(change)) return [change];
                    const rest = change.models.filter(
                        ({ name }) =>
                            selection.model !== null &&
                            name !== selection.model,
                    );
                    return rest.length > 0 ? [{ ...change, models: rest }] : [];
                });
                drafts.splice(0, drafts.length, ...kept);
                settled.push(...settling.map(() => status));
                return settling.length;
            },
            findDraftImpactCheck: async () => impactCheck,
            startDraftImpactCheck: async ({ draftHash }) => {
                impactCheck = {
                    draftHash,
                    status: 'checking',
                    breaks: null,
                    startedAt: new Date(),
                };
            },
            finishDraftImpactCheck: async ({ draftHash, outcome }) => {
                if (impactCheck?.draftHash !== draftHash) return;
                impactCheck = {
                    ...impactCheck,
                    status: outcome.status,
                    breaks: outcome.status === 'done' ? outcome.breaks : null,
                };
            },
        },
        schedulerClient: {
            checkSemanticLayerDraftImpact: queueImpactCheck,
        },
        validationService: { generateValidation },
        savedChartModel: { analyzeFieldImpact },
        repoModels: {
            getPullRequestState,
            isInstalled: async () => appInstalled,
            load: async (_organizationUuid, connection) => ({
                connection,
                baseSha: 'base-sha',
                documents: stored,
                paths: new Map(
                    stored.map(({ name }) => [name, `models/${name}.yml`]),
                ),
                modelsDirectory: 'models',
            }),
            openPullRequest,
            updatePullRequest,
        },
        projectService: {
            getWarehouseSqlBuilderSettings: async () => ({
                type: WarehouseTypes.POSTGRES,
                startOfWeek: null,
                columnTimezone: 'UTC',
                dataTimezone: null,
                convertTimestampsToUtc: false,
            }),
            getWarehouseTables: async () => ({}),
            describeWarehouseTable: async () => {
                throw new Error('no catalog in these tests');
            },
            compileQuery,
            runSqlQuery,
            setExplores,
        },
        fileStorageClient: {
            isEnabled: () => true,
            uploadTxt: async (txt, id) => {
                files.set(`${id}.txt`, txt);
                return `${id}.txt`;
            },
            getFileStream: async (fileId) => {
                const file = files.get(fileId);
                if (file === undefined) throw new NotFoundError('No file');
                return {
                    stream: Readable.from([file]),
                    contentDisposition: null,
                };
            },
            deleteFile: async (fileId) => {
                files.delete(fileId);
            },
        },
    };
    const service = new SemanticStudioService(args);
    return {
        service,
        workspaces,
        projectContext: () => projectContext,
        upsertEntries,
        getPullRequestState,
        recordPullRequestState,
        fileStorageClient: args.fileStorageClient,
        workspaceModel: args.workspaceModel,
        projectModelDocumentModel: args.projectModelDocumentModel,
        setActiveWorkspace: (next: typeof activeWorkspace) => {
            activeWorkspace = next;
        },
        track,
        studioThreads,
        draftWorkspaces,
        startWorkspace,
        finishWorkspace,
        workspaceOf,
        mergePullRequest,
        upsert,
        scheduleCompileAfterMerge,
        openPullRequest,
        updatePullRequest,
        recordedPullRequests,
        commitCalls,
        setExplores,
        runSqlQuery,
        compileQuery,
        deleteCachedExplores,
        findModelHistory,
        drafts,
        requestedBases,
        settled,
        generateValidation,
        queueImpactCheck,
        /** Stands in for the worker picking the queued check up. */
        runImpactCheck: () =>
            service.checkDraftImpact({
                projectUuid: PROJECT_UUID,
                userUuid: USER_UUID,
            }),
    };
};

const toDraftModel = ({ name, ...fragment }: LightdashModelFragment) =>
    draftModel(stringify(fragment), { name });

/** Drafts the fragments, then applies whatever passed. */
const draftAndApply = async (
    context: ReturnType<typeof setup>,
    fragments: LightdashModelFragment[],
) => {
    const { results } = await context.service.proposeDraftChange(
        deployer,
        PROJECT_UUID,
        fragments.map(toDraftModel),
        null,
        null,
    );
    const { exploreCount } = await context.service.applyDraft(
        deployer,
        PROJECT_UUID,
        null,
    );
    return { results, exploreCount };
};

describe('SemanticStudioService', () => {
    describe('analytics', () => {
        const tracked = (context: ReturnType<typeof setup>) =>
            context.track.mock.calls.map(([{ event, properties }]) => ({
                event,
                ...properties,
            }));

        it('tracks a chat change that starts a draft, then its publish', async () => {
            const context = setup();
            await draftAndApply(context, [
                {
                    name: 'orders',
                    dimensions: [
                        {
                            name: 'amount',
                            metrics: { revenue: { type: MetricType.SUM } },
                        },
                    ],
                },
            ]);
            await vi.waitFor(() =>
                expect(tracked(context)).toEqual([
                    expect.objectContaining({
                        event: 'semantic_studio.draft_started',
                        trigger: 'first_change',
                    }),
                    expect.objectContaining({
                        event: 'semantic_studio.change_saved',
                        source: 'chat',
                        modelCount: 1,
                        failedModelCount: 0,
                        startedDraft: true,
                        organizationId: ORGANIZATION_UUID,
                        projectId: PROJECT_UUID,
                        appliesAs: 'live',
                    }),
                    expect.objectContaining({
                        event: 'semantic_studio.draft_published',
                        outcome: 'live',
                        scope: 'draft',
                    }),
                ]),
            );
        });

        it('tracks a hand edit that fails with its reason and no model content', async () => {
            const context = setup();
            await context.service.saveDraftModel(
                deployer,
                PROJECT_UUID,
                'orders',
                { base: 'stale', content: orders },
            );
            await vi.waitFor(() =>
                expect(tracked(context)).toEqual([
                    {
                        event: 'semantic_studio.change_failed',
                        source: 'hand',
                        reason: 'stale',
                        modelCount: 1,
                        organizationId: ORGANIZATION_UUID,
                        projectId: PROJECT_UUID,
                        appliesAs: 'live',
                    },
                ]),
            );
        });
    });

    describe('proposing a change to the draft', () => {
        it('adds what passes to the draft and writes nothing live', async () => {
            const context = setup();
            const proposal = await context.service.proposeDraftChange(
                deployer,
                PROJECT_UUID,
                [draftModel(REVENUE_YAML)],
                { promptUuid: 'prompt-1', threadUuid: 'thread-1' },
                null,
            );
            expect(proposal.results[0].status).toBe('ready');
            expect(proposal.draftChangeUuid).toBe('draft-1');
            expect(proposal.diffs[0].contentBefore).toBe(orders);
            expect(proposal.diffs[0].contentAfter).toContain('revenue');
            expect(context.drafts[0].promptUuid).toBe('prompt-1');
            expect(context.upsert).not.toHaveBeenCalled();
        });

        it('names the draft an edit on Published starts, and only that one', async () => {
            const context = setup();
            const first = await context.service.proposeDraftChange(
                deployer,
                PROJECT_UUID,
                [draftModel(REVENUE_YAML)],
                null,
                '  Orders revenue  ',
            );
            expect(first.startedChange).toEqual({
                workspaceUuid: 'workspace-first',
                name: 'Orders revenue',
            });
            const second = await context.service.proposeDraftChange(
                deployer,
                PROJECT_UUID,
                [draftModel('label: Orders\n')],
                null,
                'Ignored',
            );
            expect(second.startedChange).toBeNull();
        });

        it('calls a draft started without a name Untitled', async () => {
            const { startedChange } = await setup().service.proposeDraftChange(
                deployer,
                PROJECT_UUID,
                [draftModel(REVENUE_YAML)],
                null,
                ' ',
            );
            expect(startedChange?.name).toBe('Untitled');
        });

        it('builds on what is already in the draft', async () => {
            const context = setup();
            await context.service.proposeDraftChange(
                deployer,
                PROJECT_UUID,
                [draftModel(REVENUE_YAML)],
                null,
                null,
            );
            const second = await context.service.proposeDraftChange(
                deployer,
                PROJECT_UUID,
                [draftModel('label: Orders\n')],
                null,
                null,
            );
            expect(second.results).toHaveLength(1);
            expect(second.diffs[0].contentBefore).toContain('revenue');
            expect(second.diffs[0].contentAfter).toContain('revenue');
            expect(second.diffs[0].contentAfter).toContain('label: Orders');
        });

        it('redefines the SQL of an existing field', async () => {
            const context = setup();
            const { results, diffs } = await context.service.proposeDraftChange(
                deployer,
                PROJECT_UUID,
                [
                    draftModel(
                        'dimensions:\n  - name: amount\n    sql: ${TABLE}.amount_usd\n',
                    ),
                ],
                null,
                null,
            );
            expect(results[0].changes).toEqual([
                { path: 'dimensions.amount.sql', action: 'redefined' },
            ]);
            expect(diffs[0].contentAfter).toContain('amount_usd');
        });

        it('removes a field', async () => {
            const context = setup();
            const { results, diffs } = await context.service.proposeDraftChange(
                deployer,
                PROJECT_UUID,
                [draftModel(null, { remove: ['dimensions.customer_id'] })],
                null,
                null,
            );
            expect(results[0].changes).toEqual([
                { path: 'dimensions.customer_id', action: 'removed' },
            ]);
            expect(diffs[0].contentAfter).not.toContain('customer_id');
        });

        it('removes a whole model, and removed stays removed for later changes', async () => {
            const context = setup({
                stored: [
                    { name: 'orders', content: orders },
                    {
                        name: 'customers',
                        content:
                            'type: model\nname: customers\nsql_from: public.customers\ndimensions:\n  - name: id\n    type: number\n    sql: ${TABLE}.id\n',
                    },
                ],
            });
            const removal = await context.service.proposeDraftChange(
                deployer,
                PROJECT_UUID,
                [draftModel(null, { name: 'customers', removeModel: true })],
                null,
                null,
            );
            expect(removal.diffs[0].contentAfter).toBeNull();
            const read = await context.service.readDraftedModel(
                deployer,
                PROJECT_UUID,
                'customers',
            );
            expect(read).toMatchObject({ content: null, inDraft: true });
            expect(read.modelNames).toEqual(['orders']);
        });

        it('fails a removal that would break another model', async () => {
            const context = setup({
                stored: [
                    {
                        name: 'orders',
                        content: `${orders}joins:\n  - join: customers\n    sql_on: \${orders.customer_id} = \${customers.id}\n`,
                    },
                    {
                        name: 'customers',
                        content:
                            'type: model\nname: customers\nsql_from: public.customers\ndimensions:\n  - name: id\n    type: number\n    sql: ${TABLE}.id\n',
                    },
                ],
            });
            const { results, draftChangeUuid } =
                await context.service.proposeDraftChange(
                    deployer,
                    PROJECT_UUID,
                    [
                        draftModel(null, {
                            name: 'customers',
                            removeModel: true,
                        }),
                    ],
                    null,
                    null,
                );
            expect(results[0].status).toBe('failed');
            expect(results[0].error).toContain(
                'This change would break orders',
            );
            expect(results[0].rejection).toMatchObject({
                kind: 'breaks_joining_model',
                models: ['orders'],
            });
            expect(draftChangeUuid).toBeNull();
        });

        it('still refuses who can see a field', async () => {
            const context = setup();
            const { results, draftChangeUuid } =
                await context.service.proposeDraftChange(
                    deployer,
                    PROJECT_UUID,
                    [
                        draftModel(
                            'dimensions:\n  - name: amount\n    required_attributes:\n      team: sales\n',
                        ),
                    ],
                    null,
                    null,
                );
            expect(results[0].refusals[0].reason).toBe('access');
            expect(draftChangeUuid).toBeNull();
        });

        it('adds none of a model when part of its change is refused', async () => {
            const { results, draftChangeUuid } =
                await setup().service.proposeDraftChange(
                    deployer,
                    PROJECT_UUID,
                    [
                        draftModel(
                            'label: Sales\ndimensions:\n  - name: amount\n    required_attributes:\n      team: sales\n',
                        ),
                    ],
                    null,
                    null,
                );
            expect(results[0]).toMatchObject({ status: 'failed', changes: [] });
            expect(draftChangeUuid).toBeNull();
        });

        it('keeps a model the warehouse rejects out of the draft', async () => {
            const context = setup({ rejectSql: 'orders' });
            const { results, diffs, draftChangeUuid } =
                await context.service.proposeDraftChange(
                    deployer,
                    PROJECT_UUID,
                    [draftModel(REVENUE_YAML)],
                    null,
                    null,
                );
            expect(results[0].status).toBe('failed');
            expect(diffs).toEqual([]);
            expect(draftChangeUuid).toBeNull();
            expect(context.drafts).toEqual([]);
        });

        it('fails YAML that does not parse', async () => {
            const context = setup();
            const { results } = await context.service.proposeDraftChange(
                deployer,
                PROJECT_UUID,
                [draftModel('- not a mapping')],
                null,
                null,
            );
            expect(results[0].status).toBe('failed');
            expect(context.drafts).toEqual([]);
        });

        it('refuses someone who cannot deploy', async () => {
            await expect(
                setup().service.proposeDraftChange(
                    viewer,
                    PROJECT_UUID,
                    [draftModel(REVENUE_YAML)],
                    null,
                    null,
                ),
            ).rejects.toThrow();
        });
    });

    describe('saving a hand edit of a model to the draft', () => {
        const ordersWithRevenue = `type: model
name: orders
label: Orders
sql_from: public.orders
dimensions:
  - name: amount
    type: number
    sql: \${TABLE}.amount
    metrics:
      revenue:
        type: sum
  - name: customer_id
    type: number
    sql: \${TABLE}.customer_id
`;

        const save = (
            context: ReturnType<typeof setup>,
            content: string,
            base = orders,
        ) =>
            context.service.saveDraftModel(deployer, PROJECT_UUID, 'orders', {
                base,
                content,
            });

        it('saves the edit as a draft change named after the model, with no question behind it', async () => {
            const context = setup();
            const saved = await save(context, ordersWithRevenue);
            expect(saved).toMatchObject({
                status: 'saved',
                draftChangeUuid: 'draft-1',
                startedChange: { name: 'Edit Orders' },
            });
            expect(context.drafts[0].promptUuid).toBeNull();
            expect(context.drafts[0].models[0].yaml).toContain('revenue');
            expect(context.upsert).not.toHaveBeenCalled();
            const read = await context.service.readDraftedModel(
                deployer,
                PROJECT_UUID,
                'orders',
            );
            expect(read.inDraft).toBe(true);
            expect(read.content).toContain('revenue');
            expect(read.content).toContain('label: Orders');
        });

        it('is built on by a later agent change, not undone by it', async () => {
            const context = setup();
            await save(context, ordersWithRevenue);
            const proposal = await context.service.proposeDraftChange(
                deployer,
                PROJECT_UUID,
                [draftModel('description: Every order\n')],
                null,
                null,
            );
            expect(proposal.diffs[0].contentAfter).toContain('revenue');
            expect(proposal.diffs[0].contentAfter).toContain('label: Orders');
            expect(proposal.diffs[0].contentAfter).toContain('Every order');
        });

        it('removes and renames parts, giving a name up and taking it again in one edit', async () => {
            const context = setup({
                stored: [{ name: 'orders', content: ordersWithRevenue }],
            });
            const edited = `type: model
name: orders
sql_from: public.orders
dimensions:
  - name: order_amount
    type: number
    sql: \${TABLE}.amount
    metrics:
      revenue:
        type: sum
`;
            const saved = await save(context, edited, ordersWithRevenue);
            expect(saved.status).toBe('saved');
            const read = await context.service.readDraftedModel(
                deployer,
                PROJECT_UUID,
                'orders',
            );
            expect(read.content).toContain('order_amount');
            expect(read.content).not.toContain('customer_id');
            expect(read.content).not.toContain('label');
        });

        it('refuses an edit started from a version the draft has moved on from', async () => {
            const context = setup();
            await context.service.proposeDraftChange(
                deployer,
                PROJECT_UUID,
                [draftModel('label: Orders\n')],
                null,
                null,
            );
            const saved = await save(context, ordersWithRevenue);
            expect(saved).toEqual({
                status: 'failed',
                error: expect.stringContaining('changed since you started'),
            });
            expect(context.drafts).toHaveLength(1);
        });

        it('refuses a change to who can see a field, and saves nothing', async () => {
            const context = setup();
            const saved = await save(
                context,
                orders.replace(
                    '  - name: customer_id\n',
                    '  - name: customer_id\n    required_attributes:\n      team: sales\n',
                ),
            );
            expect(saved).toEqual({
                status: 'failed',
                error: 'dimensions.customer_id.required_attributes changes who can see it, which cannot be changed here.',
            });
            expect(context.drafts).toEqual([]);
        });

        it('refuses showing a hidden field', async () => {
            const hidden = orders.replace(
                '  - name: customer_id\n',
                '  - name: customer_id\n    hidden: true\n',
            );
            const context = setup({
                stored: [{ name: 'orders', content: hidden }],
            });
            const saved = await save(context, orders, hidden);
            expect(saved).toEqual({
                status: 'failed',
                error: 'dimensions.customer_id.hidden changes who can see it, which cannot be changed here.',
            });
            expect(context.drafts).toEqual([]);
        });

        it('refuses renaming the model', async () => {
            const saved = await save(
                setup(),
                orders.replace('name: orders', 'name: purchases'),
            );
            expect(saved).toEqual({
                status: 'failed',
                error: expect.stringContaining('stays orders'),
            });
        });

        it('says so when the edit changes nothing the model means', async () => {
            const context = setup();
            const saved = await save(context, `# A comment\n${orders}`);
            expect(saved).toEqual({
                status: 'failed',
                error: 'This edit changes nothing the model means.',
            });
            expect(context.drafts).toEqual([]);
        });

        it('fails YAML that is not a model', async () => {
            const saved = await save(setup(), 'dimensions: nope\n');
            expect(saved.status).toBe('failed');
        });

        it('keeps an edit the warehouse rejects out of the draft', async () => {
            const context = setup({ rejectSql: 'orders' });
            const saved = await save(context, ordersWithRevenue);
            expect(saved.status).toBe('failed');
            expect(context.drafts).toEqual([]);
        });

        it('refuses someone who cannot change the models', async () => {
            await expect(
                setup().service.saveDraftModel(viewer, PROJECT_UUID, 'orders', {
                    base: orders,
                    content: ordersWithRevenue,
                }),
            ).rejects.toThrow();
        });
    });

    describe('reading the draft', () => {
        it('replays it on what is live, with the compiled explore', async () => {
            const context = setup();
            await context.service.proposeDraftChange(
                deployer,
                PROJECT_UUID,
                [draftModel(REVENUE_YAML)],
                null,
                null,
            );
            const draft = await context.service.getDraft(
                deployer,
                PROJECT_UUID,
            );
            expect(draft.changes[0].models[0].changes[0].action).toBe('added');
            expect(draft.models[0].contentBefore).toBe(orders);
            expect(draft.models[0].contentAfter).toContain('revenue');
            expect(
                draft.models[0].explore?.tables.orders.metrics.revenue,
            ).toBeDefined();
            expect(draft.errors).toEqual([]);
        });

        it('is empty for someone who cannot deploy', async () => {
            const context = setup();
            await context.service.proposeDraftChange(
                deployer,
                PROJECT_UUID,
                [draftModel(REVENUE_YAML)],
                null,
                null,
            );
            expect(
                (await context.service.getDraft(viewer, PROJECT_UUID)).changes,
            ).toEqual([]);
        });

        const ORDERS_BREAK = {
            name: 'Orders by customer',
            error: 'no field',
            chartUuid: 'chart-uuid',
            dashboardUuid: null,
        };
        const breaksWithoutCustomerId = (
            explores: (Explore | ExploreError)[],
        ) => [
            validationError('already broken', 'old'),
            ...(explores.some(
                (explore) =>
                    !isExploreError(explore) &&
                    explore.tables.orders &&
                    !explore.tables.orders.dimensions.customer_id,
            )
                ? [
                      {
                          ...validationError(
                              ORDERS_BREAK.name,
                              ORDERS_BREAK.error,
                          ),
                          chartUuid: ORDERS_BREAK.chartUuid,
                      },
                  ]
                : []),
        ];
        const dropCustomerId = draftModel(null, {
            remove: ['dimensions.customer_id'],
        });
        const impact = (
            context: ReturnType<typeof setup>,
            model: string | null,
        ) => context.service.getDraftImpact(validator, PROJECT_UUID, model);

        it('queues a check on every change to the draft and reports only what it newly breaks', async () => {
            const context = setup({ validationFor: breaksWithoutCustomerId });
            await context.service.proposeDraftChange(
                validator,
                PROJECT_UUID,
                [dropCustomerId],
                null,
                null,
            );
            expect(context.queueImpactCheck).toHaveBeenCalledTimes(1);
            expect(await impact(context, null)).toEqual({
                status: 'checking',
                breaks: [],
            });

            await context.runImpactCheck();
            expect(await impact(context, null)).toEqual({
                status: 'done',
                breaks: [ORDERS_BREAK],
            });
            expect(context.generateValidation.mock.calls[0][4]).toEqual([
                'orders',
            ]);

            await context.service.proposeDraftChange(
                validator,
                PROJECT_UUID,
                [draftModel(REVENUE_YAML)],
                null,
                null,
            );
            expect(context.queueImpactCheck).toHaveBeenCalledTimes(2);
            expect((await impact(context, null)).status).toBe('checking');
        });

        it('reads as unchecked when the draft changed without a check being queued', async () => {
            const context = setup();
            await context.service.proposeDraftChange(
                deployer,
                PROJECT_UUID,
                [draftModel(REVENUE_YAML)],
                null,
                null,
            );
            expect(context.queueImpactCheck).not.toHaveBeenCalled();
            expect((await impact(context, null)).status).toBe('unchecked');

            await context.service.requestDraftImpactCheck(
                validator,
                PROJECT_UUID,
            );
            await context.runImpactCheck();
            expect(await impact(context, null)).toEqual({
                status: 'done',
                breaks: [],
            });
            expect(context.generateValidation).toHaveBeenCalledTimes(1);
        });

        it('says what each model of the draft breaks alone, validating nothing for a new model', async () => {
            const context = setup({ validationFor: breaksWithoutCustomerId });
            await context.service.proposeDraftChange(
                validator,
                PROJECT_UUID,
                [dropCustomerId, toDraftModel(customers)],
                null,
                null,
            );
            await context.runImpactCheck();
            expect((await impact(context, 'orders')).breaks).toEqual([
                ORDERS_BREAK,
            ]);
            expect((await impact(context, 'customers')).breaks).toEqual([]);
            expect((await impact(context, null)).breaks).toEqual([
                ORDERS_BREAK,
            ]);
            // Orders alone and the whole draft, each on the draft and on what is live.
            expect(context.generateValidation).toHaveBeenCalledTimes(4);
        });

        it('reads as failed when the check could not finish', async () => {
            const context = setup();
            await context.service.proposeDraftChange(
                validator,
                PROJECT_UUID,
                [draftModel(REVENUE_YAML)],
                null,
                null,
            );
            context.generateValidation.mockRejectedValueOnce(
                new Error('validator down'),
            );
            await expect(context.runImpactCheck()).rejects.toThrow(
                'validator down',
            );
            expect((await impact(context, null)).status).toBe('failed');
        });

        it('checks no saved content for someone who cannot validate', async () => {
            const context = setup();
            await context.service.proposeDraftChange(
                deployer,
                PROJECT_UUID,
                [draftModel(REVENUE_YAML)],
                null,
                null,
            );
            expect(
                await context.service.getDraftImpact(
                    deployer,
                    PROJECT_UUID,
                    null,
                ),
            ).toEqual({ status: 'done', breaks: [] });
            await expect(
                context.service.requestDraftImpactCheck(deployer, PROJECT_UUID),
            ).rejects.toThrow(ForbiddenError);
            expect(context.queueImpactCheck).not.toHaveBeenCalled();
        });
    });

    describe('the development view of a draft', () => {
        it('compiles the drafted models for the person who drafted them', async () => {
            const context = setup();
            expect(
                await context.service.findDraftExplores(deployer, PROJECT_UUID),
            ).toBeNull();
            await context.service.proposeDraftChange(
                deployer,
                PROJECT_UUID,
                [draftModel(REVENUE_YAML)],
                null,
                null,
            );
            const explores = await context.service.findDraftExplores(
                deployer,
                PROJECT_UUID,
            );
            const drafted = explores?.get('orders');
            expect(
                drafted && !isExploreError(drafted)
                    ? Object.keys(drafted.tables.orders.metrics)
                    : [],
            ).toContain('revenue');
            expect(context.setExplores).not.toHaveBeenCalled();
        });

        it('marks a model the draft removes, and is nothing to someone who cannot change the project', async () => {
            const context = setup();
            await context.service.proposeDraftChange(
                deployer,
                PROJECT_UUID,
                [draftModel(null, { removeModel: true })],
                null,
                null,
            );
            expect(
                (
                    await context.service.findDraftExplores(
                        deployer,
                        PROJECT_UUID,
                    )
                )?.get('orders'),
            ).toBeNull();
            expect(
                await context.service.findDraftExplores(viewer, PROJECT_UUID),
            ).toBeNull();
        });
    });

    describe('trying a dbt change before its preview', () => {
        const project = {
            prUrl: 'https://github.com/acme/shop/pull/1',
            explores: [TRY_OUT_EXPLORE],
        };

        it('is forgotten once its own pull request settles, not another one', async () => {
            const context = setup({ dbtConnection: DBT_IN_GITHUB });
            const owner = {
                projectUuid: PROJECT_UUID,
                userUuid: repoWriter.userUuid,
            };
            const findTryOut = () =>
                findDbtDraftExplores(
                    {
                        storage: context.fileStorageClient,
                        workspaceModel: {
                            findActive: context.workspaceModel.findActive,
                            findBranchCompile: async () => null,
                        },
                    },
                    owner,
                );
            await saveDbtTryOut(
                context.fileStorageClient,
                owner,
                null,
                project,
            );
            await context.service.recordPullRequestState(
                repoWriter,
                PROJECT_UUID,
                'https://github.com/acme/shop/pull/2',
                'closed',
                false,
            );
            expect(await findTryOut()).not.toBeNull();
            await context.service.recordPullRequestState(
                repoWriter,
                PROJECT_UUID,
                project.prUrl,
                'merged',
                false,
            );
            expect(await findTryOut()).toBeNull();
        });
    });

    describe('the order of a draft', () => {
        it('moves a change one place, and stays put at either end', async () => {
            const context = setup();
            await context.service.proposeDraftChange(
                deployer,
                PROJECT_UUID,
                [draftModel(REVENUE_YAML)],
                null,
                null,
            );
            await context.service.proposeDraftChange(
                deployer,
                PROJECT_UUID,
                [draftModel('label: Orders\n')],
                null,
                null,
            );
            const order = () =>
                context.drafts.map((change) => change.draftChangeUuid);
            expect(order()).toEqual(['draft-1', 'draft-2']);
            await context.service.moveDraftChange(
                deployer,
                PROJECT_UUID,
                'draft-2',
                'earlier',
            );
            expect(order()).toEqual(['draft-2', 'draft-1']);
            await context.service.moveDraftChange(
                deployer,
                PROJECT_UUID,
                'draft-2',
                'earlier',
            );
            expect(order()).toEqual(['draft-2', 'draft-1']);
            await expect(
                context.service.moveDraftChange(
                    deployer,
                    PROJECT_UUID,
                    'missing',
                    'later',
                ),
            ).rejects.toThrow(NotFoundError);
            await expect(
                context.service.moveDraftChange(
                    viewer,
                    PROJECT_UUID,
                    'draft-1',
                    'later',
                ),
            ).rejects.toThrow(ForbiddenError);
        });
    });

    describe('what is happening around a draft', () => {
        it('lists the saved content that reads a field the draft redefines, and nothing for a field it only adds', async () => {
            const context = setup({ usedFields: ['orders_amount'] });
            expect(
                await context.service.getDraftUsage(deployer, PROJECT_UUID),
            ).toEqual({ fields: [], checkedFields: 0 });
            await context.service.proposeDraftChange(
                deployer,
                PROJECT_UUID,
                [
                    draftModel(
                        `dimensions:
  - name: amount
    type: number
    sql: \${TABLE}.amount * 100
    metrics:
      revenue:
        type: sum
`,
                    ),
                ],
                null,
                null,
            );
            const usage = await context.service.getDraftUsage(
                deployer,
                PROJECT_UUID,
            );
            expect(usage.fields).toEqual([
                {
                    model: 'orders',
                    fieldId: 'orders_amount',
                    label: 'Amount',
                    kind: 'changed',
                    charts: [{ uuid: 'chart-1', name: 'Saved chart' }],
                    dashboards: 0,
                    scheduledDeliveries: 0,
                },
            ]);
            expect(usage.checkedFields).toBe(1);
            expect(
                await context.service.getDraftUsage(viewer, PROJECT_UUID),
            ).toEqual({ fields: [], checkedFields: 0 });
        });

        it('says who else is changing a drafted model and what was published under it', async () => {
            const at = new Date('2026-01-02T00:00:00Z');
            const context = setup({
                otherDrafters: [
                    otherDrafter({
                        name: 'Ada Lovelace',
                        changes: [[draftModel('label: Sales\n')]],
                    }),
                    otherDrafter({
                        name: 'Alan Turing',
                        changes: [
                            [
                                draftModel('label: People\n', {
                                    name: 'customers',
                                }),
                            ],
                        ],
                    }),
                ],
                publishedSince: new Map([
                    ['orders', { by: 'Grace Hopper', at, isYours: false }],
                ]),
            });
            await context.service.proposeDraftChange(
                deployer,
                PROJECT_UUID,
                [draftModel(REVENUE_YAML)],
                null,
                null,
            );
            const draft = await context.service.getDraft(
                deployer,
                PROJECT_UUID,
            );
            expect(draft.models).toEqual([
                expect.objectContaining({
                    model: 'orders',
                    alsoChanging: [
                        expect.objectContaining({
                            name: 'Ada Lovelace',
                            paths: ['label'],
                            isStale: false,
                            canDiscard: false,
                        }),
                    ],
                    publishedSince: { by: 'Grace Hopper', at, isYours: false },
                }),
            ]);
        });
    });

    test('a change waiting in an open pull request is described against what is live', async () => {
        const pullRequestUrl = 'https://github.example/acme/analytics/pull/7';
        const context = setup({
            inReview: [{ pullRequestUrl, models: [draftModel(REVENUE_YAML)] }],
        });
        const draft = await context.service.getDraft(deployer, PROJECT_UUID);
        expect(draft.changes).toEqual([]);
        expect(draft.inReview).toEqual([
            {
                model: 'orders',
                pullRequestUrl,
                changes: [
                    {
                        path: 'dimensions.amount.metrics.revenue',
                        action: 'added',
                    },
                ],
                contentBefore: orders,
                contentAfter: expect.stringContaining('revenue:'),
            },
        ]);
    });

    describe("someone else's draft", () => {
        const stale = () =>
            otherDrafter({
                lastActiveAt: new Date(Date.now() - 8 * DAY_MS),
                changes: [[draftModel('label: Sales\n')]],
            });
        const recent = () =>
            otherDrafter({
                lastActiveAt: new Date(Date.now() - DAY_MS),
                changes: [[draftModel('label: Sales\n')]],
            });

        it('marks a draft stale after a week, and only an admin may discard it', async () => {
            const context = setup({ otherDrafters: [stale()] });
            const drafterAs = async (person: SessionUser) =>
                (await context.service.getDraft(person, PROJECT_UUID))
                    .othersDrafting[0].drafters[0];
            expect(await drafterAs(projectAdmin)).toEqual(
                expect.objectContaining({
                    userUuid: OTHER_UUID,
                    isStale: true,
                    canDiscard: true,
                }),
            );
            expect(await drafterAs(deployer)).toEqual(
                expect.objectContaining({ isStale: true, canDiscard: false }),
            );
        });

        it('shows their draft of a model against live', async () => {
            const context = setup({ otherDrafters: [recent()] });
            const shown = await context.service.getOthersDraftModel(
                deployer,
                PROJECT_UUID,
                OTHER_UUID,
                'orders',
            );
            expect(shown.contentBefore).toBe(orders);
            expect(shown.contentAfter).toContain('label: Sales');
            await expect(
                context.service.getOthersDraftModel(
                    viewer,
                    PROJECT_UUID,
                    OTHER_UUID,
                    'orders',
                ),
            ).rejects.toThrow(ForbiddenError);
            await expect(
                context.service.getOthersDraftModel(
                    deployer,
                    PROJECT_UUID,
                    OTHER_UUID,
                    'customers',
                ),
            ).rejects.toThrow(NotFoundError);
        });

        it('lets an admin discard a stale draft of a model, as its owner', async () => {
            const context = setup({ otherDrafters: [stale()] });
            const update = vi.spyOn(
                context.projectModelDocumentModel,
                'updateDraftChangeStatus',
            );
            await context.service.discardOthersDraftModel(
                projectAdmin,
                PROJECT_UUID,
                OTHER_UUID,
                'orders',
            );
            expect(update).toHaveBeenCalledWith({
                projectUuid: PROJECT_UUID,
                userUuid: OTHER_UUID,
                workspaceUuid: 'other-workspace',
                drafts: { changeUuids: ['other-change-0'], model: 'orders' },
                status: 'discarded',
                pullRequestUrl: null,
                discardedByUserUuid: USER_UUID,
            });
        });

        it('records no discarder when owners discard their own draft', async () => {
            const context = setup();
            await context.service.proposeDraftChange(
                deployer,
                PROJECT_UUID,
                [draftModel(REVENUE_YAML)],
                null,
                null,
            );
            const update = vi.spyOn(
                context.projectModelDocumentModel,
                'updateDraftChangeStatus',
            );
            await context.service.discardDraft(deployer, PROJECT_UUID, {
                kind: 'model',
                model: 'orders',
            });
            expect(update).toHaveBeenCalledWith(
                expect.objectContaining({
                    userUuid: USER_UUID,
                    status: 'discarded',
                    discardedByUserUuid: null,
                }),
            );
        });

        it.each([
            ['someone who is not an admin', deployer, stale],
            ['an admin, but the draft is not stale', projectAdmin, recent],
            ['someone who cannot use Studio', viewer, stale],
        ])('refuses %s', async (_case, person, drafter) => {
            const context = setup({ otherDrafters: [drafter()] });
            const update = vi.spyOn(
                context.projectModelDocumentModel,
                'updateDraftChangeStatus',
            );
            await expect(
                context.service.discardOthersDraftModel(
                    person,
                    PROJECT_UUID,
                    OTHER_UUID,
                    'orders',
                ),
            ).rejects.toThrow(ForbiddenError);
            expect(update).not.toHaveBeenCalled();
        });

        it('only ever reaches other people, never the viewer', async () => {
            const context = setup({ otherDrafters: [stale()] });
            await expect(
                context.service.discardOthersDraftModel(
                    projectAdmin,
                    PROJECT_UUID,
                    USER_UUID,
                    'orders',
                ),
            ).rejects.toThrow(NotFoundError);
        });
    });

    describe('reconciling the draft with live', () => {
        const drafted = async (context: ReturnType<typeof setup>) => {
            await context.service.proposeDraftChange(
                deployer,
                PROJECT_UUID,
                [draftModel(REVENUE_YAML)],
                null,
                null,
            );
            return context;
        };
        const reconciliationOf = async (context: ReturnType<typeof setup>) =>
            (await context.service.getDraft(deployer, PROJECT_UUID)).models[0]
                .reconciliation;

        it('records the version a change was made on and is current while live stays there', async () => {
            const context = await drafted(setup());
            expect(context.drafts[0].baseVersions).toEqual({ orders: 1 });
            expect(await reconciliationOf(context)).toEqual({
                state: 'current',
                liveVersion: 1,
                merged: [],
                conflicts: [],
            });
        });

        it('merges what was published to other parts of the model', async () => {
            const context = await drafted(
                setup({
                    baseContents: [
                        [
                            'orders',
                            orders.replace(
                                'type: model',
                                'type: model\nlabel: Old',
                            ),
                        ],
                    ],
                }),
            );
            context.drafts[0].baseVersions = { orders: 0 };
            expect(await reconciliationOf(context)).toEqual({
                state: 'merged',
                liveVersion: 1,
                merged: ['label'],
                conflicts: [],
            });
        });

        it('reports a part both sides changed, until the person keeps theirs', async () => {
            const context = await drafted(
                setup({
                    baseContents: [
                        [
                            'orders',
                            orders.replace(
                                '    sql: ${TABLE}.amount\n',
                                '    sql: ${TABLE}.amount\n    metrics:\n      revenue:\n        type: count\n',
                            ),
                        ],
                    ],
                }),
            );
            context.drafts[0].baseVersions = { orders: 0 };
            const reconciliation = await reconciliationOf(context);
            expect(reconciliation?.state).toBe('conflict');
            expect(reconciliation?.conflicts).toEqual([
                {
                    path: 'dimensions.amount.metrics.revenue',
                    base: 'type: count',
                    live: null,
                    mine: 'type: sum',
                },
            ]);
            await expect(
                context.service.keepDraftModel(
                    deployer,
                    PROJECT_UUID,
                    'orders',
                    7,
                ),
            ).rejects.toThrow('published again');
            await context.service.keepDraftModel(
                deployer,
                PROJECT_UUID,
                'orders',
                1,
            );
            expect((await reconciliationOf(context))?.state).toBe('current');
        });

        it('publishes over a part both sides changed, replacing what was published there', async () => {
            const context = await drafted(
                setup({
                    baseContents: [
                        [
                            'orders',
                            orders.replace(
                                '    sql: ${TABLE}.amount\n',
                                '    sql: ${TABLE}.amount\n    metrics:\n      revenue:\n        type: count\n',
                            ),
                        ],
                    ],
                }),
            );
            context.drafts[0].baseVersions = { orders: 0 };
            expect((await reconciliationOf(context))?.state).toBe('conflict');
            const published = await context.service.applyDraft(
                deployer,
                PROJECT_UUID,
                null,
            );
            expect(published.failures).toEqual([]);
            expect(context.commitCalls).toHaveLength(1);
        });

        it('takes the live version of one contested part and leaves the rest of the draft', async () => {
            const context = await drafted(
                setup({
                    baseContents: [
                        [
                            'orders',
                            orders.replace(
                                '    sql: ${TABLE}.amount\n',
                                '    sql: ${TABLE}.amount\n    metrics:\n      revenue:\n        type: count\n',
                            ),
                        ],
                    ],
                }),
            );
            await context.service.proposeDraftChange(
                deployer,
                PROJECT_UUID,
                [draftModel('label: Sales\n')],
                null,
                null,
            );
            context.drafts[0].baseVersions = { orders: 0 };
            expect((await reconciliationOf(context))?.state).toBe('conflict');
            await context.service.takeLiveDraftPart(
                deployer,
                PROJECT_UUID,
                'orders',
                'dimensions.amount.metrics.revenue',
            );
            const draft = await context.service.getDraft(
                deployer,
                PROJECT_UUID,
            );
            expect(draft.models[0].reconciliation?.conflicts).toEqual([]);
            // Live exactly, plus the one change the draft kept.
            expect(draft.models[0].contentAfter).toBe(
                `${orders}label: Sales\n`,
            );
            expect(context.drafts.at(-1)?.models).toEqual([
                expect.objectContaining({
                    restore: ['dimensions.amount.metrics.revenue'],
                }),
            ]);
        });

        it('still sees a conflict after the changes are reordered', async () => {
            const context = await drafted(
                setup({
                    baseContents: [
                        [
                            'orders',
                            orders.replace(
                                '    sql: ${TABLE}.amount\n',
                                '    sql: ${TABLE}.amount\n    metrics:\n      revenue:\n        type: count\n',
                            ),
                        ],
                    ],
                }),
            );
            await context.service.proposeDraftChange(
                deployer,
                PROJECT_UUID,
                [draftModel('label: Sales\n')],
                null,
                null,
            );
            context.drafts[0].baseVersions = { orders: 0 };
            context.drafts.reverse();
            expect((await reconciliationOf(context))?.state).toBe('conflict');
            // The oldest base is the one read, whichever change comes first.
            expect(context.requestedBases.at(-1)).toEqual(['orders', 0]);
        });

        it('runs one publish for requests that arrive together', async () => {
            const context = await drafted(setup());
            const [first, second] = await Promise.all([
                context.service.applyDraft(deployer, PROJECT_UUID, null),
                context.service.applyDraft(deployer, PROJECT_UUID, null),
            ]);
            expect(second).toBe(first);
            expect(context.commitCalls).toHaveLength(1);
        });

        it('does not bring back a model that was removed live', async () => {
            const stored = [{ name: 'orders', content: orders }];
            const context = await drafted(
                setup({ stored, baseContents: [['orders', orders]] }),
            );
            stored.splice(0);
            const draft = await context.service.getDraft(
                deployer,
                PROJECT_UUID,
            );
            expect(draft.models).toEqual([]);
            await context.service.applyDraft(deployer, PROJECT_UUID, null);
            expect(context.commitCalls).toEqual([]);
        });

        it('says nothing when the base was never recorded', async () => {
            const context = await drafted(setup());
            context.drafts[0].baseVersions = null;
            expect(await reconciliationOf(context)).toBeNull();
        });
    });

    describe('settling the draft', () => {
        it('applies every change as one change set that names the latest question', async () => {
            const context = setup();
            await context.service.proposeDraftChange(
                deployer,
                PROJECT_UUID,
                [draftModel(REVENUE_YAML)],
                { promptUuid: 'prompt-1', threadUuid: 'thread-1' },
                null,
            );
            await context.service.proposeDraftChange(
                deployer,
                PROJECT_UUID,
                [draftModel('label: Orders\n')],
                { promptUuid: 'prompt-2', threadUuid: 'thread-1' },
                null,
            );
            const outcome = await context.service.applyDraft(
                deployer,
                PROJECT_UUID,
                null,
            );
            expect(outcome.failures).toEqual([]);
            expect(context.commitCalls).toHaveLength(1);
            expect(context.commitCalls[0].source).toEqual({
                kind: 'draft',
                promptUuid: 'prompt-2',
                drafts: { changeUuids: ['draft-1', 'draft-2'], model: null },
            });
            expect(context.commitCalls[0].documents[0].content).toContain(
                'revenue',
            );
            expect(context.setExplores).toHaveBeenCalled();
        });

        it('commits nothing when any part stopped passing', async () => {
            const context = setup();
            await context.service.proposeDraftChange(
                deployer,
                PROJECT_UUID,
                [draftModel(REVENUE_YAML)],
                null,
                null,
            );
            context.draftWorkspaces.set(
                'draft-2',
                context.workspaceOf('first'),
            );
            context.drafts.push({
                draftChangeUuid: 'draft-2',
                baseVersions: null,
                projectContextEntries: null,
                promptUuid: null,
                question: null,
                createdAt: new Date(),
                models: [draftModel('- not a mapping')],
            });
            const outcome = await context.service.applyDraft(
                deployer,
                PROJECT_UUID,
                null,
            );
            expect(outcome.exploreCount).toBeNull();
            expect(outcome.failures).toHaveLength(1);
            expect(context.commitCalls).toEqual([]);
            expect(context.drafts).toHaveLength(2);
        });

        it('applies one model of a mixed change and leaves the other drafted', async () => {
            const context = setup();
            context.drafts.push({
                draftChangeUuid: 'draft-1',
                baseVersions: null,
                projectContextEntries: null,
                promptUuid: null,
                question: null,
                createdAt: new Date(),
                models: [
                    draftModel(REVENUE_YAML),
                    { ...draftModel('label: Other\n'), name: 'other' },
                ],
            });
            const outcome = await context.service.applyDraft(
                deployer,
                PROJECT_UUID,
                draftModel(REVENUE_YAML).name,
            );
            expect(outcome.failures).toEqual([]);
            expect(
                context.commitCalls[0].documents.map(({ name }) => name),
            ).toEqual([draftModel(REVENUE_YAML).name]);
            expect(context.commitCalls[0].source).toMatchObject({
                drafts: {
                    changeUuids: ['draft-1'],
                    model: draftModel(REVENUE_YAML).name,
                },
            });
        });

        it('discards one model of a mixed change, then fails on one that is gone', async () => {
            const context = setup();
            context.drafts.push({
                draftChangeUuid: 'draft-1',
                baseVersions: null,
                projectContextEntries: null,
                promptUuid: null,
                question: null,
                createdAt: new Date(),
                models: [
                    draftModel(REVENUE_YAML),
                    { ...draftModel('label: Other\n'), name: 'other' },
                ],
            });
            await context.service.discardDraft(deployer, PROJECT_UUID, {
                kind: 'model',
                model: 'other',
            });
            expect(
                context.drafts.flatMap(({ models }) =>
                    models.map(({ name }) => name),
                ),
            ).toEqual([draftModel(REVENUE_YAML).name]);
            await expect(
                context.service.discardDraft(deployer, PROJECT_UUID, {
                    kind: 'model',
                    model: 'other',
                }),
            ).rejects.toThrow(NotFoundError);
        });

        it('marks a draft that is live already as applied, not discarded', async () => {
            const context = setup();
            context.drafts.push({
                draftChangeUuid: 'draft-1',
                baseVersions: null,
                projectContextEntries: null,
                promptUuid: null,
                question: null,
                createdAt: new Date(),
                models: [draftModel('sql_from: public.orders\n')],
            });
            const outcome = await context.service.applyDraft(
                deployer,
                PROJECT_UUID,
                null,
            );
            expect(outcome).toEqual({
                exploreCount: null,
                failures: [],
                pullRequestUrl: null,
                merge: null,
            });
            expect(context.commitCalls).toEqual([]);
            expect(context.settled).toEqual(['applied']);
        });

        it('reads a drafted model only for someone who can change the project', async () => {
            await expect(
                setup().service.readDraftedModel(
                    viewer,
                    PROJECT_UUID,
                    'orders',
                ),
            ).rejects.toThrow(ForbiddenError);
        });

        it('discards one change, then fails on one that is gone', async () => {
            const context = setup();
            await context.service.proposeDraftChange(
                deployer,
                PROJECT_UUID,
                [draftModel(REVENUE_YAML)],
                null,
                null,
            );
            await context.service.discardDraft(deployer, PROJECT_UUID, {
                kind: 'change',
                changeUuid: 'draft-1',
            });
            expect(context.drafts).toEqual([]);
            await expect(
                context.service.discardDraft(deployer, PROJECT_UUID, {
                    kind: 'change',
                    changeUuid: 'draft-1',
                }),
            ).rejects.toThrow(NotFoundError);
        });
    });

    it('merges, compiles, saves and deploys a patch across models', async () => {
        const context = setup();
        const { upsert, setExplores } = context;
        const outcome = await draftAndApply(context, [
            customers,
            {
                name: 'orders',
                dimensions: [
                    {
                        name: 'amount',
                        metrics: { revenue: { type: MetricType.SUM } },
                    },
                ],
                joins: [
                    {
                        join: 'customers',
                        sql_on: '${orders.customer_id} = ${customers.id}',
                    },
                ],
            },
        ]);

        expect(outcome.results.map(({ status }) => status)).toEqual([
            'ready',
            'ready',
        ]);
        expect(outcome.exploreCount).toBe(2);
        expect(upsert).toHaveBeenCalledWith(
            PROJECT_UUID,
            expect.arrayContaining([
                expect.objectContaining({ name: 'customers' }),
                expect.objectContaining({ name: 'orders' }),
            ]),
            USER_UUID,
        );
        const [, , explores] = setExplores.mock.calls[0];
        const deployed = explores.find(({ name }) => name === 'orders');
        if (!deployed || isExploreError(deployed))
            throw new Error('Expected the orders explore to compile');
        expect(deployed.tables.orders.metrics.revenue.type).toBe(
            MetricType.SUM,
        );
        expect(deployed.joinedTables.map(({ table }) => table)).toEqual([
            'customers',
        ]);
    });

    it('drops a model that does not compile and still deploys the rest', async () => {
        const context = setup();
        const { upsert, setExplores } = context;
        const outcome = await draftAndApply(context, [
            customers,
            {
                name: 'orders',
                metrics: {
                    broken: {
                        type: MetricType.NUMBER,
                        sql: '${does_not_exist} * 2',
                    },
                },
            },
        ]);

        expect(outcome.results[0].status).toBe('ready');
        expect(outcome.results[1]).toMatchObject({
            model: 'orders',
            status: 'failed',
            changes: [],
        });
        expect(outcome.results[1].error).toContain('does_not_exist');
        expect(upsert).toHaveBeenCalledWith(
            PROJECT_UUID,
            [expect.objectContaining({ name: 'customers' })],
            USER_UUID,
        );
        const [, , explores] = setExplores.mock.calls[0];
        expect(explores.filter(isExploreError)).toEqual([]);
    });

    it('runs each patched model on the warehouse and drops the ones it rejects', async () => {
        const context = setup({
            rejectSql: 'public.missing',
        });
        const { upsert, setExplores, runSqlQuery } = context;
        const outcome = await draftAndApply(context, [
            customers,
            {
                name: 'missing',
                sql_from: 'public.missing',
                dimensions: [
                    {
                        name: 'id',
                        type: DimensionType.NUMBER,
                        sql: '${TABLE}.id',
                        metrics: { rows: { type: MetricType.COUNT } },
                    },
                ],
            },
        ]);

        expect(outcome.results[0].status).toBe('ready');
        expect(outcome.results[1]).toMatchObject({
            model: 'missing',
            status: 'failed',
            error: 'The warehouse refused missing when it was checked. relation "public.missing" does not exist',
            rejection: {
                kind: 'warehouse_refused',
                detail: 'relation "public.missing" does not exist',
            },
        });
        expect(runSqlQuery.mock.calls.map(([, , sql]) => sql)).toEqual(
            expect.arrayContaining([
                expect.stringContaining(
                    'FROM (SELECT * FROM public.customers AS no_rows WHERE 1 = 0) AS "customers"',
                ),
            ]),
        );
        expect(upsert).toHaveBeenCalledWith(
            PROJECT_UUID,
            [expect.objectContaining({ name: 'customers' })],
            USER_UUID,
        );
        const [, , explores] = setExplores.mock.calls[0];
        expect(explores.map(({ name }) => name)).toEqual([
            'orders',
            'customers',
        ]);
    });

    it('compiles each patched model through the query builder, grouped by its own and each joined model', async () => {
        const context = setup({
            rejectMetric: 'orders_revenue',
        });
        const { setExplores, compileQuery, runSqlQuery } = context;
        const outcome = await draftAndApply(context, [
            customers,
            {
                name: 'orders',
                dimensions: [
                    {
                        name: 'amount',
                        metrics: { revenue: { type: MetricType.SUM } },
                    },
                ],
                joins: [
                    {
                        join: 'customers',
                        sql_on: '${orders.customer_id} = ${customers.id}',
                    },
                ],
            },
        ]);

        expect(outcome.results[0].status).toBe('ready');
        expect(outcome.results[1]).toMatchObject({
            model: 'orders',
            status: 'failed',
        });
        expect(outcome.results[1]).toMatchObject({
            error: expect.stringContaining(
                "orders can't be used in a query as written. Tried to reference a dimension",
            ),
            rejection: { kind: 'query_builder' },
        });
        const groupings = compileQuery.mock.calls
            .map(([{ body }]) => body)
            .filter(({ metrics }) => metrics.includes('orders_revenue'))
            .map(({ dimensions }) => dimensions);
        expect(groupings).toEqual([['orders_amount'], ['customers_id']]);
        expect(
            runSqlQuery.mock.calls.some(([, , sql]) =>
                sql.includes('public.orders'),
            ),
        ).toBe(false);
        const [, , explores] = setExplores.mock.calls[0];
        const deployed = explores.find(({ name }) => name === 'orders');
        if (!deployed || isExploreError(deployed))
            throw new Error('Expected the stored orders explore');
        expect(deployed.tables.orders.metrics).toEqual({});
    });

    describe('one draft per workspace', () => {
        const proposeIn = (
            context: ReturnType<typeof setup>,
            threadUuid: string,
            yaml: string,
        ) => {
            context.studioThreads.add(threadUuid);
            return context.service.proposeDraftChange(
                deployer,
                PROJECT_UUID,
                [draftModel(yaml)],
                { promptUuid: `prompt-${threadUuid}`, threadUuid },
                null,
            );
        };
        const draftedQuestions = async (context: ReturnType<typeof setup>) =>
            (
                await context.service.getDraft(deployer, PROJECT_UUID)
            ).changes.map(({ draftChangeUuid }) => draftChangeUuid);

        it('keeps edits from different conversations in the same checkout', async () => {
            const context = setup();
            await proposeIn(context, 'thread-1', REVENUE_YAML);
            await proposeIn(context, 'thread-2', 'label: Orders\n');
            expect(await draftedQuestions(context)).toEqual([
                'draft-1',
                'draft-2',
            ]);
            expect(context.startWorkspace).not.toHaveBeenCalled();
        });

        it("reads one workspace's changes alone, whichever is active, without changes from before workspaces", async () => {
            const context = setup();
            context.drafts.push({
                draftChangeUuid: 'legacy',
                baseVersions: null,
                projectContextEntries: null,
                promptUuid: null,
                question: null,
                createdAt: new Date(),
                models: [draftModel('label: Legacy\n')],
            });
            context.setActiveWorkspace({ threadUuid: 'thread-1', prUrl: null });
            await proposeIn(context, 'thread-1', REVENUE_YAML);
            context.setActiveWorkspace({ threadUuid: 'thread-2', prUrl: null });
            await proposeIn(context, 'thread-1', 'label: Orders\n');
            const first = await context.service.getWorkspaceDraft(
                deployer,
                PROJECT_UUID,
                context.workspaceOf('thread-1'),
            );
            expect(
                first.changes.map(({ draftChangeUuid }) => draftChangeUuid),
            ).toEqual(['draft-2']);
            expect(first.models[0].contentAfter).toContain('revenue');
            const second = await context.service.getWorkspaceDraft(
                deployer,
                PROJECT_UUID,
                context.workspaceOf('thread-2'),
            );
            expect(
                second.changes.map(({ draftChangeUuid }) => draftChangeUuid),
            ).toEqual(['draft-3']);
            expect(second.models[0].contentAfter).not.toContain('revenue');
        });

        it("refuses to read someone else's workspace", async () => {
            const context = setup();
            context.setActiveWorkspace({ threadUuid: 'thread-1', prUrl: null });
            await proposeIn(context, 'thread-1', REVENUE_YAML);
            await expect(
                context.service.getWorkspaceDraft(
                    { ...deployer, userUuid: 'someone-else' },
                    PROJECT_UUID,
                    context.workspaceOf('thread-1'),
                ),
            ).rejects.toThrow("This change is someone else's");
        });

        it('publishes only the active workspace and finishes that workspace', async () => {
            const context = setup();
            context.setActiveWorkspace({ threadUuid: 'thread-1', prUrl: null });
            await proposeIn(context, 'thread-1', REVENUE_YAML);
            context.setActiveWorkspace({ threadUuid: 'thread-2', prUrl: null });
            await proposeIn(context, 'thread-1', 'label: Orders\n');
            await context.service.applyDraft(deployer, PROJECT_UUID, null);
            expect(context.commitCalls[0].source).toMatchObject({
                drafts: { changeUuids: ['draft-2'] },
            });
            expect(context.commitCalls[0].workspaceUuid).toBe(
                context.workspaceOf('thread-2'),
            );
            expect(context.finishWorkspace).toHaveBeenCalledWith(
                expect.anything(),
                context.workspaceOf('thread-2'),
            );
        });

        it('finishes the workspace when its whole draft is discarded, not when one change is', async () => {
            const context = setup();
            context.setActiveWorkspace({ threadUuid: 'thread-1', prUrl: null });
            await proposeIn(context, 'thread-1', REVENUE_YAML);
            await proposeIn(context, 'thread-1', 'label: Orders\n');
            await context.service.discardDraft(deployer, PROJECT_UUID, {
                kind: 'change',
                changeUuid: 'draft-1',
            });
            expect(context.finishWorkspace).not.toHaveBeenCalled();
            await context.service.discardDraft(deployer, PROJECT_UUID, {
                kind: 'all',
            });
            expect(context.finishWorkspace).toHaveBeenCalledWith(
                {
                    projectUuid: PROJECT_UUID,
                    userUuid: USER_UUID,
                    workspaceUuid: context.workspaceOf('thread-1'),
                },
                context.workspaceOf('thread-1'),
            );
            expect(context.drafts).toEqual([]);
        });

        it('finishes the threadless workspace started by a manual edit', async () => {
            const context = setup();
            await context.service.proposeDraftChange(
                deployer,
                PROJECT_UUID,
                [draftModel(REVENUE_YAML)],
                null,
                null,
            );
            await context.service.discardDraft(deployer, PROJECT_UUID, {
                kind: 'all',
            });
            expect(context.finishWorkspace).toHaveBeenCalledWith(
                expect.anything(),
                context.workspaceOf('first'),
            );
        });

        it("publishes a workspace's change over what another workspace published to the same part since", async () => {
            const stored = [{ name: 'orders', content: orders, version: 1 }];
            const context = setup({
                stored,
                baseContents: [['orders', orders]],
            });
            context.setActiveWorkspace({ threadUuid: 'thread-1', prUrl: null });
            await proposeIn(context, 'thread-1', REVENUE_YAML);
            context.setActiveWorkspace({ threadUuid: 'thread-2', prUrl: null });
            await proposeIn(
                context,
                'thread-1',
                REVENUE_YAML.replace('sum', 'count'),
            );
            const published = await context.service.applyDraft(
                deployer,
                PROJECT_UUID,
                null,
            );
            expect(published.failures).toEqual([]);
            stored.splice(0, 1, {
                name: 'orders',
                content: context.commitCalls[0].documents[0].content ?? '',
                version: 2,
            });
            context.setActiveWorkspace({ threadUuid: 'thread-1', prUrl: null });
            const second = await context.service.applyDraft(
                deployer,
                PROJECT_UUID,
                null,
            );
            expect(second.failures).toEqual([]);
            expect(context.commitCalls).toHaveLength(2);
        });
    });

    describe('derived models', () => {
        const latest: LightdashModelFragment = {
            name: 'latest_orders',
            sql_from:
                'select * from (select *, row_number() over () rn from public.orders) o where rn = 1',
            dimensions: [
                { name: 'id', type: DimensionType.NUMBER, sql: '${TABLE}.id' },
            ],
        };

        it('deploys a query as a model and checks it on the warehouse', async () => {
            const context = setup();
            const { setExplores, runSqlQuery } = context;
            const { results } = await draftAndApply(context, [latest]);
            expect(results[0].status).toBe('ready');
            const [, , explores] = setExplores.mock.calls[0];
            const deployed = explores.find(
                ({ name }) => name === 'latest_orders',
            );
            if (!deployed || isExploreError(deployed))
                throw new Error('Expected the derived explore');
            expect(deployed.tables.latest_orders.sqlTable).toBe(
                `(\n${latest.sql_from}\n)`,
            );
            expect(
                runSqlQuery.mock.calls.some(([, , sql]) =>
                    sql.includes(
                        `SELECT * FROM (\n${latest.sql_from}\n) AS no_rows WHERE 1 = 0`,
                    ),
                ),
            ).toBe(true);
        });

        it('refuses more than one statement', async () => {
            const context = setup();
            const { upsert } = context;
            const { results } = await draftAndApply(context, [
                { ...latest, sql_from: 'select 1; drop table orders' },
            ]);
            expect(results[0].status).toBe('failed');
            expect(results[0].error).toContain('one SELECT');
            expect(upsert).not.toHaveBeenCalled();
        });
    });

    describe('keys and joins', () => {
        const join: LightdashModelFragment = {
            name: 'orders',
            joins: [
                {
                    join: 'customers',
                    sql_on: '${orders.customer_id} = ${customers.id}',
                },
            ],
        };
        const apply = async (
            duplicated: string[],
            fragments: LightdashModelFragment[],
        ) => {
            const context = setup({ duplicated });
            const { results } = await draftAndApply(context, fragments);
            return { results, upsert: context.upsert };
        };

        it('keeps a primary key that identifies one row', async () => {
            const { results } = await apply(
                [],
                [{ name: 'orders', primary_key: 'customer_id' }],
            );
            expect(results[0].status).toBe('ready');
        });

        it('fails a primary key with duplicates', async () => {
            const { results } = await apply(
                ['customer_id'],
                [{ name: 'orders', primary_key: 'customer_id' }],
            );
            expect(results[0].status).toBe('failed');
            expect(results[0].error).toContain('not unique');
        });

        it('records a measured many-to-one join', async () => {
            const { results, upsert } = await apply(
                ['customer_id'],
                [customers, join],
            );
            expect(results.map(({ status }) => status)).toEqual([
                'ready',
                'ready',
            ]);
            expect(JSON.stringify(upsert.mock.calls)).toContain(
                'relationship: many-to-one',
            );
        });

        it('fails a many-to-many join', async () => {
            const { results } = await apply(
                ['customer_id', '.id'],
                [customers, join],
            );
            expect(results[1].error).toContain('many-to-many');
        });

        it('fails a one-to-many join until the model has a primary key', async () => {
            const { results } = await apply(['.id'], [customers, join]);
            expect(results[1].error).toContain('primary_key');
            const withKey = await apply(
                ['.id'],
                [customers, { ...join, primary_key: 'customer_id' }],
            );
            expect(withKey.results[1].status).toBe('ready');
            expect(JSON.stringify(withKey.upsert.mock.calls)).toContain(
                'relationship: one-to-many',
            );
        });
    });

    it('drafts and deploys nothing when a fragment changes nothing', async () => {
        const context = setup();
        const outcome = await draftAndApply(context, [
            { name: 'orders', sql_from: 'public.orders' },
        ]);
        expect(outcome.results[0].status).toBe('unchanged');
        expect(outcome.exploreCount).toBeNull();
        expect(context.drafts).toEqual([]);
        expect(context.setExplores).not.toHaveBeenCalled();
    });

    it('refuses without permission, with the flag off, or on a dbt project', async () => {
        const propose = (
            context: ReturnType<typeof setup>,
            asUser: SessionUser,
        ) =>
            context.service.proposeDraftChange(
                asUser,
                PROJECT_UUID,
                [toDraftModel(customers)],
                null,
                null,
            );
        await expect(propose(setup(), viewer)).rejects.toThrow(ForbiddenError);
        await expect(
            propose(setup({ enabled: false }), deployer),
        ).rejects.toThrow(ForbiddenError);
        await expect(
            propose(setup({ dbtConnection: DBT_IN_GITHUB }), deployer),
        ).rejects.toThrow(ParameterError);
        expect(
            await setup().service.getStoredModels(viewer, PROJECT_UUID),
        ).toEqual({ models: [] });
        expect(
            await setup().service.getStoredModels(deployer, PROJECT_UUID),
        ).toEqual({ models: ['orders'] });
    });

    it('refuses to replace models that were deployed from elsewhere', async () => {
        await expect(
            draftAndApply(
                setup({ stored: [], exploreTypes: [ExploreType.DEFAULT] }),
                [customers],
            ),
        ).rejects.toThrow(ParameterError);

        const outcome = await draftAndApply(
            setup({ stored: [], exploreTypes: [ExploreType.VIRTUAL] }),
            [customers],
        );
        expect(outcome.exploreCount).toBe(1);
    });

    it('says so up front when the models were deployed from elsewhere', async () => {
        expect(
            await setup({
                stored: [],
                exploreTypes: [ExploreType.DEFAULT],
            }).service.getPageStatus(deployer, PROJECT_UUID),
        ).toEqual({
            enabled: false,
            blocker: 'models_from_outside',
            appliesAs: 'live',
        });
        expect(
            await setup({
                stored: [],
                exploreTypes: [ExploreType.VIRTUAL],
            }).service.getPageStatus(deployer, PROJECT_UUID),
        ).toMatchObject({ enabled: true, blocker: null });
        // What the rest of the app polls stays as cheap as it was.
        expect(
            await setup({
                stored: [],
                exploreTypes: [ExploreType.DEFAULT],
            }).service.getStatus(deployer, PROJECT_UUID),
        ).toMatchObject({ enabled: true, blocker: null });
    });

    it('says the models are in the model sources when the project compiles only its sources', async () => {
        expect(
            await setup({
                stored: [],
                exploreTypes: [ExploreType.DEFAULT],
                individualDbtSourceCompile: true,
                hasModelSources: true,
            }).service.getPageStatus(deployer, PROJECT_UUID),
        ).toEqual({
            enabled: false,
            blocker: 'models_in_sources',
            appliesAs: 'live',
        });
        expect(
            await setup({
                stored: [],
                exploreTypes: [ExploreType.DEFAULT],
                individualDbtSourceCompile: false,
                hasModelSources: true,
            }).service.getPageStatus(deployer, PROJECT_UUID),
        ).toMatchObject({ enabled: false, blocker: 'models_from_outside' });
    });

    describe('concurrent writes', () => {
        it('rereads and retries when another write lands first', async () => {
            const context = setup({ staleCommits: 1 });
            const outcome = await draftAndApply(context, [customers]);
            expect(outcome.exploreCount).toBe(2);
            expect(context.commitCalls).toHaveLength(2);
            expect(context.upsert).toHaveBeenCalledTimes(1);
        });

        it('gives up after repeated conflicts', async () => {
            const context = setup({ staleCommits: 5 });
            await expect(draftAndApply(context, [customers])).rejects.toThrow(
                ModelDocumentsChangedError,
            );
            expect(context.commitCalls).toHaveLength(3);
        });

        it('passes every stored version so a stale read is caught', async () => {
            const context = setup();
            await draftAndApply(context, [customers]);
            expect(context.commitCalls[0].readVersions).toEqual(
                new Map([['orders', 1]]),
            );
            expect(context.commitCalls[0].source).toMatchObject({
                kind: 'draft',
                promptUuid: null,
            });
        });
    });

    describe('getModel', () => {
        it('returns the YAML and history of a stored model', async () => {
            const { service, findModelHistory } = setup();
            expect(
                await service.getModel(deployer, PROJECT_UUID, 'orders'),
            ).toEqual({
                name: 'orders',
                content: orders,
                version: 1,
                history: [],
            });
            expect(findModelHistory).toHaveBeenCalledWith(
                PROJECT_UUID,
                'orders',
            );
        });

        it('names whose change a later change wrote over', async () => {
            const { service, findModelHistory } = setup();
            const change = (
                by: string,
                before: string,
                after: string,
                byUserUuid: string | null = `user-${by}`,
            ) => ({
                changeSetUuid: `set-${by}`,
                source: 'draft' as const,
                question: null,
                reverted: false,
                createdAt: new Date(),
                contentBefore: before,
                contentAfter: after,
                otherModels: [],
                by,
                byUserUuid,
            });
            const labelled = orders.replace(
                'name: orders',
                'name: orders\nlabel: A',
            );
            findModelHistory.mockResolvedValueOnce([
                change(
                    'Grace',
                    labelled,
                    labelled.replace('label: A', 'label: B'),
                ),
                change('Ada', orders, labelled),
            ]);
            const model = await service.getModel(
                deployer,
                PROJECT_UUID,
                'orders',
            );
            expect(model?.history.map(({ replaced }) => replaced)).toEqual([
                { by: 'Ada', paths: ['label'] },
                null,
            ]);
            findModelHistory.mockResolvedValueOnce([
                change(
                    'Sam',
                    labelled,
                    labelled.replace('label: A', 'label: B'),
                    'user-sam-2',
                ),
                change('Sam', orders, labelled, 'user-sam-1'),
            ]);
            const sameName = await service.getModel(
                deployer,
                PROJECT_UUID,
                'orders',
            );
            // Two people who share a name are still two people.
            expect(sameName?.history[0].replaced).toEqual({
                by: 'Sam',
                paths: ['label'],
            });
        });

        it('returns null for a model the project does not keep', async () => {
            expect(
                await setup().service.getModel(
                    deployer,
                    PROJECT_UUID,
                    'missing',
                ),
            ).toBeNull();
        });

        it('shows nothing to someone who cannot change the project', async () => {
            expect(
                await setup().service.getModel(viewer, PROJECT_UUID, 'orders'),
            ).toBeNull();
        });

        it('shows nothing on a project with a dbt connection', async () => {
            expect(
                await setup({
                    dbtConnection: DBT_IN_GITHUB,
                }).service.getModel(deployer, PROJECT_UUID, 'orders'),
            ).toBeNull();
        });
    });

    describe('a project whose models live in a repository', () => {
        const repo = (overrides: Parameters<typeof setup>[0] = {}) =>
            setup({ dbtConnection: MODELS_IN_GITHUB, ...overrides });

        it('applies a draft as a pull request and takes nothing live', async () => {
            const context = repo();
            await context.service.proposeDraftChange(
                repoWriter,
                PROJECT_UUID,
                [draftModel(REVENUE_YAML)],
                null,
                null,
            );
            const outcome = await context.service.applyDraft(
                repoWriter,
                PROJECT_UUID,
                null,
            );
            expect(outcome).toEqual({
                exploreCount: null,
                failures: [],
                pullRequestUrl: PULL_REQUEST_URL,
                merge: null,
            });
            expect(context.mergePullRequest).not.toHaveBeenCalled();
            const [{ writes, title }] = context.openPullRequest.mock.calls[0];
            expect(writes.get('orders')).toContain('revenue');
            expect(title).toBe('Update semantic layer: orders');
            expect(context.commitCalls).toHaveLength(0);
            expect(context.setExplores).not.toHaveBeenCalled();
            // The draft stays while its pull request is open, so it can still be read, tried and added to.
            expect(context.drafts).toHaveLength(1);
            expect(context.recordedPullRequests).toEqual([]);
        });

        it('merges the pull request when publishing asks to', async () => {
            const context = repo();
            await context.service.proposeDraftChange(
                repoWriter,
                PROJECT_UUID,
                [draftModel(REVENUE_YAML)],
                null,
                null,
            );
            const outcome = await context.service.applyDraft(
                repoWriter,
                PROJECT_UUID,
                null,
                true,
            );
            expect(outcome.merge).toEqual({ merged: true });
            expect(context.mergePullRequest).toHaveBeenCalledWith({
                user: repoWriter,
                projectUuid: PROJECT_UUID,
                prUrl: PULL_REQUEST_URL,
                incrementalCompile: true,
            });
            // The merge is what settles the draft.
            expect(context.drafts).toHaveLength(0);
            expect(context.recordedPullRequests).toEqual([PULL_REQUEST_URL]);
        });

        it('leaves the pull request open and says why when the repository refuses the merge', async () => {
            const context = repo();
            context.mergePullRequest.mockRejectedValueOnce(
                new Error('Required status check "ci" is expected.'),
            );
            await context.service.proposeDraftChange(
                repoWriter,
                PROJECT_UUID,
                [draftModel(REVENUE_YAML)],
                null,
                null,
            );
            const outcome = await context.service.applyDraft(
                repoWriter,
                PROJECT_UUID,
                null,
                true,
            );
            expect(outcome).toMatchObject({
                failures: [],
                pullRequestUrl: PULL_REQUEST_URL,
                merge: {
                    merged: false,
                    reason: 'Required status check "ci" is expected.',
                },
            });
            expect(context.drafts).toHaveLength(1);
        });

        it('keeps the draft and its workspace when the pull request closes, and settles it when it merges elsewhere', async () => {
            const context = repo();
            await context.service.proposeDraftChange(
                repoWriter,
                PROJECT_UUID,
                [draftModel(REVENUE_YAML)],
                null,
                null,
            );
            await context.service.applyDraft(repoWriter, PROJECT_UUID, null);
            await context.service.recordPullRequestState(
                repoWriter,
                PROJECT_UUID,
                PULL_REQUEST_URL,
                'closed',
                false,
            );
            expect(context.recordPullRequestState).toHaveBeenLastCalledWith(
                PROJECT_UUID,
                PULL_REQUEST_URL,
                'closed',
                false,
            );
            expect(context.drafts).toHaveLength(1);
            await context.service.recordPullRequestState(
                repoWriter,
                PROJECT_UUID,
                PULL_REQUEST_URL,
                'merged',
                false,
            );
            expect(context.recordPullRequestState).toHaveBeenLastCalledWith(
                PROJECT_UUID,
                PULL_REQUEST_URL,
                'merged',
                true,
            );
            expect(context.drafts).toHaveLength(0);
        });

        it('sends a draft whole, never one model of it', async () => {
            const context = repo();
            await context.service.proposeDraftChange(
                repoWriter,
                PROJECT_UUID,
                [draftModel(REVENUE_YAML)],
                null,
                null,
            );
            await expect(
                context.service.applyDraft(repoWriter, PROJECT_UUID, 'orders'),
            ).rejects.toThrow(/sent whole/);
            expect(context.openPullRequest).not.toHaveBeenCalled();
        });

        it('opens one pull request when the same draft is applied twice', async () => {
            const context = repo();
            await context.service.proposeDraftChange(
                repoWriter,
                PROJECT_UUID,
                [draftModel(REVENUE_YAML)],
                null,
                null,
            );
            await context.service.applyDraft(repoWriter, PROJECT_UUID, null);
            const second = await context.service.applyDraft(
                repoWriter,
                PROJECT_UUID,
                null,
            );
            // The second send goes to the pull request the first one opened.
            expect(second.pullRequestUrl).toBe(PULL_REQUEST_URL);
            expect(context.openPullRequest).toHaveBeenCalledTimes(1);
            expect(context.updatePullRequest).toHaveBeenCalledTimes(1);
            expect(context.updatePullRequest.mock.calls[0][0].prUrl).toBe(
                PULL_REQUEST_URL,
            );
        });

        it('is off for a repository the GitHub App cannot reach', async () => {
            expect(
                await setup({
                    dbtConnection: {
                        ...GITHUB_REPO,
                        semanticLayer: 'lightdash',
                        authorization_method: 'personal_access_token',
                    },
                }).service.getStatus(repoWriter, PROJECT_UUID),
            ).toEqual({
                enabled: false,
                blocker: 'unsupported_connection',
                appliesAs: 'pull_request',
            });
        });

        it('opens no pull request for a draft that stopped passing', async () => {
            const context = repo();
            context.drafts.push({
                draftChangeUuid: 'draft-1',
                baseVersions: null,
                projectContextEntries: null,
                promptUuid: null,
                question: null,
                createdAt: new Date(),
                models: [draftModel('- not a mapping')],
            });
            const outcome = await context.service.applyDraft(
                repoWriter,
                PROJECT_UUID,
                null,
            );
            expect(outcome.failures).not.toEqual([]);
            expect(context.openPullRequest).not.toHaveBeenCalled();
        });

        it('says how a draft applies', async () => {
            expect(
                await repo().service.getStatus(repoWriter, PROJECT_UUID),
            ).toEqual({
                enabled: true,
                blocker: null,
                appliesAs: 'pull_request',
            });
            expect(
                await setup().service.getStatus(deployer, PROJECT_UUID),
            ).toEqual({ enabled: true, blocker: null, appliesAs: 'live' });
        });

        it('shows changes only to those who can make them', async () => {
            const dbt = setup({ dbtConnection: DBT_IN_GITHUB }).service;
            await expect(
                dbt.listWorkspaces(viewer, PROJECT_UUID),
            ).rejects.toThrow(/cannot change/);
            await expect(
                dbt.listWorkspaces(deployer, PROJECT_UUID),
            ).rejects.toThrow(/cannot change/);
            await expect(
                dbt.getWorkspace(viewer, PROJECT_UUID, 'workspace-uuid'),
            ).rejects.toThrow(/cannot change/);
            await expect(
                dbt.finishWorkspace(viewer, PROJECT_UUID, 'workspace-uuid'),
            ).rejects.toThrow(/cannot change/);
        });

        it('keeps no draft on a dbt project, where the agent edits the repository', async () => {
            const dbt = () => setup({ dbtConnection: DBT_IN_GITHUB });
            expect(
                await dbt().service.getStatus(repoWriter, PROJECT_UUID),
            ).toEqual({
                enabled: true,
                blocker: null,
                appliesAs: 'dbt_pull_request',
            });
            expect(
                await dbt().service.getStatus(deployer, PROJECT_UUID),
            ).toEqual({
                enabled: false,
                blocker: 'no_repository_access',
                appliesAs: 'dbt_pull_request',
            });
            expect(
                await setup({
                    dbtConnection: DBT_IN_GITHUB,
                    enabled: false,
                }).service.getStatus(repoWriter, PROJECT_UUID),
            ).toEqual({
                enabled: false,
                blocker: 'no_access',
                appliesAs: 'dbt_pull_request',
            });
            expect(
                await dbt().service.getStoredModels(repoWriter, PROJECT_UUID),
            ).toEqual({ models: [] });
            expect(
                await dbt().service.getDraft(repoWriter, PROJECT_UUID),
            ).toEqual(expect.objectContaining({ changes: [] }));
        });

        it('needs permission to write to the repository, and the GitHub App', async () => {
            expect(
                await repo().service.getStoredModels(deployer, PROJECT_UUID),
            ).toEqual({ models: [] });
            expect(
                await repo({ appInstalled: false }).service.getStoredModels(
                    repoWriter,
                    PROJECT_UUID,
                ),
            ).toEqual({ models: [] });
        });

        it('keeps no history of its own and undoes nothing', async () => {
            const context = repo();
            expect(
                await context.service.getModel(
                    repoWriter,
                    PROJECT_UUID,
                    'orders',
                ),
            ).toEqual(expect.objectContaining({ history: [] }));
            expect(context.findModelHistory).not.toHaveBeenCalled();
            await expect(
                context.service.undo(repoWriter, PROJECT_UUID, ['change-set']),
            ).rejects.toThrow();
            expect(context.commitCalls).toHaveLength(0);
        });
    });

    describe('undo', () => {
        const customersYaml = `type: model
name: customers
sql_from: public.customers
dimensions:
  - name: id
    type: number
    sql: \${TABLE}.id
`;
        const ordersEdited = `${orders}\n# edited\n`;
        const created: ChangeSet = {
            changeSetUuid: 'created-customers',
            revertedByChangeSetUuid: null,
            createdAt: new Date('2026-11-09T10:00:00Z'),
            revisions: [
                {
                    name: 'customers',
                    contentBefore: null,
                    contentAfter: customersYaml,
                },
            ],
        };
        const patched: ChangeSet = {
            changeSetUuid: 'patched-orders',
            revertedByChangeSetUuid: null,
            createdAt: new Date('2026-11-09T11:00:00Z'),
            revisions: [
                {
                    name: 'orders',
                    contentBefore: orders,
                    contentAfter: ordersEdited,
                },
            ],
        };
        const stored = [
            { name: 'orders', content: ordersEdited, version: 2 },
            { name: 'customers', content: customersYaml, version: 1 },
        ];

        it('restores what each change set replaced and deletes what it created', async () => {
            const {
                service,
                commitCalls,
                upsert,
                setExplores,
                deleteCachedExplores,
            } = setup({
                stored,
                changeSets: [created, patched],
            });
            await service.undo(deployer, PROJECT_UUID, [
                'created-customers',
                'patched-orders',
            ]);
            expect(deleteCachedExplores).toHaveBeenCalledWith(PROJECT_UUID, [
                'customers',
            ]);
            expect(commitCalls[0]).toMatchObject({
                source: {
                    kind: 'undo',
                    reverts: ['created-customers', 'patched-orders'],
                },
                readVersions: new Map([
                    ['orders', 2],
                    ['customers', 1],
                ]),
            });
            expect(upsert.mock.calls[0][1]).toEqual(
                expect.arrayContaining([
                    { name: 'customers', content: null },
                    { name: 'orders', content: orders },
                ]),
            );
            const [, , explores] = setExplores.mock.calls[0];
            expect(explores.map(({ name }) => name)).toEqual(['orders']);
        });

        it('removes the last model without deploying an empty set', async () => {
            const { service, setExplores, deleteCachedExplores } = setup({
                stored: [{ name: 'customers', content: customersYaml }],
                changeSets: [created],
            });
            await expect(
                service.undo(deployer, PROJECT_UUID, ['created-customers']),
            ).resolves.toEqual({ exploreCount: 0 });
            expect(deleteCachedExplores).toHaveBeenCalledWith(PROJECT_UUID, [
                'customers',
            ]);
            expect(setExplores).not.toHaveBeenCalled();
        });

        it('refuses when a model changed after the change set', async () => {
            const { service, commitCalls } = setup({
                stored: [
                    {
                        name: 'orders',
                        content: `${orders}\n# later\n`,
                        version: 3,
                    },
                ],
                changeSets: [patched],
            });
            await expect(
                service.undo(deployer, PROJECT_UUID, ['patched-orders']),
            ).rejects.toThrow('orders changed after this');
            expect(commitCalls).toHaveLength(0);
        });

        it('undoes a change once the later change to the model was undone', async () => {
            const { service, upsert } = setup({
                stored: [{ name: 'orders', content: ordersEdited, version: 3 }],
                changeSets: [patched],
            });
            await service.undo(deployer, PROJECT_UUID, ['patched-orders']);
            expect(upsert.mock.calls[0][1]).toEqual([
                { name: 'orders', content: orders },
            ]);
        });

        it('undoes a change while an unrelated model is already broken', async () => {
            const broken = {
                name: 'bad',
                content:
                    'type: model\nname: bad\nsql_from: public.bad\ndimensions:\n  - name: id\n    type: number\n    sql: ${TABLE}.id\nmetrics:\n  broken:\n    type: number\n    sql: ${does_not_exist} * 2\n',
            };
            const { service, upsert } = setup({
                stored: [
                    { name: 'orders', content: ordersEdited, version: 2 },
                    broken,
                ],
                changeSets: [patched],
            });
            await service.undo(deployer, PROJECT_UUID, ['patched-orders']);
            expect(upsert.mock.calls[0][1]).toEqual([
                { name: 'orders', content: orders },
            ]);
        });

        it('refuses a change set that was undone or does not exist', async () => {
            const { service } = setup({
                stored,
                changeSets: [{ ...patched, revertedByChangeSetUuid: 'later' }],
            });
            await expect(
                service.undo(deployer, PROJECT_UUID, ['patched-orders']),
            ).rejects.toThrow('already undone');
            await expect(
                service.undo(deployer, PROJECT_UUID, ['missing']),
            ).rejects.toThrow(NotFoundError);
        });

        it('refuses without permission', async () => {
            const { service } = setup({ stored, changeSets: [patched] });
            await expect(
                service.undo(viewer, PROJECT_UUID, ['patched-orders']),
            ).rejects.toThrow(ForbiddenError);
        });
    });
});

describe('workspace pull request reconciliation', () => {
    const workspace = (index: number): SemanticStudioWorkspace => ({
        workspaceUuid: String(index),
        projectUuid: PROJECT_UUID,
        name: 'Update orders',
        threadUuid: String(index),
        agentUuid: null,
        owner: { userUuid: USER_UUID, name: 'Owner' },
        isMine: true,
        isActive: false,
        pullRequest: {
            url: `https://github.com/acme/orders/pull/${index}`,
            state: 'open',
        },
        createdAt: new Date(),
        updatedAt: new Date(),
        finishedAt: null,
        publishedLive: false,
    });

    it.each(['merged', 'closed'] as const)(
        'returns externally %s changes as finished',
        async (state) => {
            const context = setup();
            context.workspaces.push(workspace(1));
            context.getPullRequestState.mockResolvedValue(state);
            const result = await context.service.listWorkspaces(
                deployer,
                PROJECT_UUID,
            );
            expect(result.mine).toEqual([]);
            expect(result.recent[0].pullRequest?.state).toBe(state);
            expect(result.recent[0].isActive).toBe(false);
            expect(context.recordPullRequestState).toHaveBeenCalledWith(
                PROJECT_UUID,
                workspace(1).pullRequest?.url,
                state,
                // A dbt draft has nothing kept on the server, so a closed pull request ends it too.
                true,
            );
            // Only a merge brings new models, so only a merge refreshes the project.
            expect(context.scheduleCompileAfterMerge).toHaveBeenCalledTimes(
                state === 'merged' ? 1 : 0,
            );
            if (state === 'merged') {
                expect(context.scheduleCompileAfterMerge).toHaveBeenCalledWith(
                    deployer,
                    PROJECT_UUID,
                    true,
                );
            }
        },
    );

    it('refreshes the project once when checks first see a merge made elsewhere', async () => {
        const context = setup();
        context.workspaces.push(workspace(1));
        const url = workspace(1).pullRequest?.url ?? '';
        await context.service.recordPullRequestState(
            deployer,
            PROJECT_UUID,
            url,
            'merged',
            false,
        );
        await context.service.recordPullRequestState(
            deployer,
            PROJECT_UUID,
            url,
            'merged',
            false,
        );
        expect(context.scheduleCompileAfterMerge).toHaveBeenCalledTimes(1);
        expect(context.scheduleCompileAfterMerge).toHaveBeenCalledWith(
            deployer,
            PROJECT_UUID,
            true,
        );
    });

    it('does not compile again for a merge made in the app', async () => {
        const context = setup();
        context.workspaces.push(workspace(1));
        await context.service.mergePullRequest(
            deployer,
            PROJECT_UUID,
            workspace(1).pullRequest?.url ?? '',
            { sha: undefined, incrementalCompile: false },
        );
        expect(context.mergePullRequest).toHaveBeenCalledTimes(1);
        expect(context.scheduleCompileAfterMerge).not.toHaveBeenCalled();
    });

    it('only checks five own unfinished pull requests, active first', async () => {
        const context = setup();
        context.workspaces.push(
            { ...workspace(0), isMine: false },
            { ...workspace(1), finishedAt: new Date() },
            { ...workspace(2), pullRequest: null },
            ...Array.from({ length: 7 }, (_, i) => workspace(i + 3)),
            { ...workspace(10), isActive: true },
        );
        await context.service.listWorkspaces(deployer, PROJECT_UUID);
        expect(context.getPullRequestState).toHaveBeenCalledTimes(5);
        expect(context.getPullRequestState.mock.calls[0]).toEqual([
            ORGANIZATION_UUID,
            { type: DbtProjectType.NONE },
            workspace(10).pullRequest?.url,
        ]);
    });

    it('keeps stored state on provider failure or unavailable state', async () => {
        const context = setup();
        context.workspaces.push(workspace(1), workspace(2));
        context.getPullRequestState.mockRejectedValueOnce(
            new Error('Unavailable'),
        );
        const result = await context.service.listWorkspaces(
            deployer,
            PROJECT_UUID,
        );
        expect(result.mine).toHaveLength(2);
        expect(context.recordPullRequestState).not.toHaveBeenCalled();
    });

    it('does not write an unchanged open state', async () => {
        const context = setup();
        context.workspaces.push(workspace(1));
        context.getPullRequestState.mockResolvedValue('open');
        await context.service.listWorkspaces(deployer, PROJECT_UUID);
        expect(context.recordPullRequestState).not.toHaveBeenCalled();
    });
});

describe('project context in the draft', () => {
    const hr: ProjectContextEntry = {
        id: 'hr',
        kind: 'definition',
        content: '"HR" = the high-risk cohort.',
        terms: ['HR'],
        objects: [],
    };
    const active = {
        op: 'create' as const,
        id: null,
        kind: 'definition' as const,
        content: '"Active" means ordered in the last 30 days.',
        terms: ['active'],
        objects: [],
    };

    it('drafts an entry, shows the file with its diff, and makes it live on publish', async () => {
        const context = setup({ liveContext: [hr] });
        const drafted = await context.service.draftProjectContextEntry(
            deployer,
            PROJECT_UUID,
            active,
            null,
            'Active customers',
        );
        expect(drafted).toMatchObject({ entryId: 'active', op: 'create' });
        expect(drafted.startedChange?.name).toBe('Active customers');
        expect(context.projectContext()).toEqual([hr]);

        const draft = await context.service.getDraft(deployer, PROJECT_UUID);
        expect(draft.models).toEqual([]);
        expect(draft.changes[0].projectContextEntries).toEqual(['active']);
        expect(draft.projectContext?.contentBefore).toContain('high-risk');
        expect(draft.projectContext?.contentBefore).not.toContain('Active');
        expect(draft.projectContext?.contentAfter).toContain(
            '"Active" means ordered in the last 30 days.',
        );

        const published = await context.service.applyDraft(
            deployer,
            PROJECT_UUID,
            null,
        );
        expect(published.failures).toEqual([]);
        expect(context.projectContext()).toEqual([
            hr,
            {
                id: 'active',
                kind: 'definition',
                content: active.content,
                terms: ['active'],
                objects: [],
            },
        ]);
        expect(context.drafts).toEqual([]);
    });

    it('replaces an entry by id on top of an earlier draft of it', async () => {
        const context = setup({ liveContext: [hr] });
        await context.service.draftProjectContextEntry(
            deployer,
            PROJECT_UUID,
            { ...active, op: 'update', id: 'hr', content: 'First.' },
            null,
            null,
        );
        await context.service.draftProjectContextEntry(
            deployer,
            PROJECT_UUID,
            { ...active, op: 'update', id: 'hr', content: 'Second.' },
            null,
            null,
        );
        const draft = await context.service.getDraft(deployer, PROJECT_UUID);
        expect(draft.projectContext?.contentAfter).toContain('Second.');
        expect(draft.projectContext?.contentAfter).not.toContain('First.');
        await context.service.applyDraft(deployer, PROJECT_UUID, null);
        expect(context.projectContext()).toEqual([
            { ...hr, content: 'Second.', terms: ['active'] },
        ]);
    });

    it('leaves the context out of a publish of one model', async () => {
        const context = setup();
        await context.service.draftProjectContextEntry(
            deployer,
            PROJECT_UUID,
            active,
            null,
            null,
        );
        await context.service.proposeDraftChange(
            deployer,
            PROJECT_UUID,
            [toDraftModel({ name: 'orders', label: 'All orders' })],
            null,
            null,
        );
        await context.service.applyDraft(deployer, PROJECT_UUID, 'orders');
        expect(context.upsertEntries).not.toHaveBeenCalled();
        expect(
            (await context.service.getDraft(deployer, PROJECT_UUID))
                .projectContext,
        ).not.toBeNull();
    });

    it('refuses on a project whose context lives in its repository', async () => {
        const context = setup({ dbtConnection: DBT_IN_GITHUB });
        await expect(
            context.service.draftProjectContextEntry(
                deployer,
                PROJECT_UUID,
                active,
                null,
                null,
            ),
        ).rejects.toThrow(ParameterError);
        expect(context.drafts).toEqual([]);
    });

    it('refuses an entry the project context schema rejects', async () => {
        const context = setup();
        await expect(
            context.service.draftProjectContextEntry(
                deployer,
                PROJECT_UUID,
                { ...active, content: '' },
                null,
                null,
            ),
        ).rejects.toThrow(/Invalid lightdash.project_context.yml/);
        expect(context.drafts).toEqual([]);
    });

    it('finishes the workspace when a context-only draft is published', async () => {
        const context = setup();
        const { startedChange } =
            await context.service.draftProjectContextEntry(
                deployer,
                PROJECT_UUID,
                active,
                null,
                'Active customers',
            );
        await context.service.applyDraft(deployer, PROJECT_UUID, null);
        expect(context.finishWorkspace).toHaveBeenCalledWith(
            expect.anything(),
            startedChange?.workspaceUuid,
        );
    });

    it('takes no context live when the model write keeps conflicting', async () => {
        const context = setup({ liveContext: [hr], staleCommits: 5 });
        await context.service.draftProjectContextEntry(
            deployer,
            PROJECT_UUID,
            active,
            null,
            null,
        );
        await context.service.proposeDraftChange(
            deployer,
            PROJECT_UUID,
            [toDraftModel({ name: 'orders', label: 'All orders' })],
            null,
            null,
        );
        await expect(
            context.service.applyDraft(deployer, PROJECT_UUID, null),
        ).rejects.toThrow(ModelDocumentsChangedError);
        expect(context.projectContext()).toEqual([hr]);
        expect(context.drafts).toHaveLength(2);
    });

    it('takes no context live when the draft is discarded while it publishes', async () => {
        const context = setup({ liveContext: [hr] });
        await context.service.draftProjectContextEntry(
            deployer,
            PROJECT_UUID,
            active,
            null,
            null,
        );
        const model = context.projectModelDocumentModel;
        const read = model.findDraftChanges.bind(model);
        // A discard lands right after the publish reads the draft.
        vi.spyOn(model, 'findDraftChanges').mockImplementation(
            async (owner) => {
                const changes = await read(owner);
                context.drafts.splice(0);
                return changes;
            },
        );
        await expect(
            context.service.applyDraft(deployer, PROJECT_UUID, null),
        ).rejects.toThrow(/changed while it was being published/);
        expect(context.projectContext()).toEqual([hr]);
    });

    it('refuses a publish whose merged context fails the schema, and keeps the draft', async () => {
        const context = setup();
        await context.service.draftProjectContextEntry(
            deployer,
            PROJECT_UUID,
            active,
            null,
            null,
        );
        context.upsertEntries.mockRejectedValueOnce(
            new ParseError('Invalid lightdash.project_context.yml: bad entry'),
        );
        await expect(
            context.service.applyDraft(deployer, PROJECT_UUID, null),
        ).rejects.toThrow(
            /cannot be published: Invalid lightdash.project_context.yml: bad entry/,
        );
        expect(context.drafts).toHaveLength(1);
    });

    it('keeps drafted context and says why once the project keeps its models in a repository', async () => {
        const context = setup({ dbtConnection: MODELS_IN_GITHUB });
        await context.service.proposeDraftChange(
            repoWriter,
            PROJECT_UUID,
            [draftModel(REVENUE_YAML)],
            null,
            null,
        );
        context.draftWorkspaces.set(
            'draft-2',
            context.draftWorkspaces.get('draft-1') ?? null,
        );
        context.drafts.push({
            draftChangeUuid: 'draft-2',
            baseVersions: null,
            projectContextEntries: [hr],
            promptUuid: null,
            question: null,
            createdAt: new Date(),
            models: [],
        });
        await expect(
            context.service.applyDraft(repoWriter, PROJECT_UUID, null),
        ).rejects.toThrow(/now keeps it in lightdash.project_context.yml/);
        expect(context.openPullRequest).not.toHaveBeenCalled();
        expect(context.upsertEntries).not.toHaveBeenCalled();
        expect(context.drafts).toHaveLength(2);
    });
});
