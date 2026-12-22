import { Ability } from '@casl/ability';
import {
    AiAgentReviewRemediation,
    DbtProjectType,
    defineUserAbility,
    ExpectedNotFoundError,
    FeatureFlags,
    ForbiddenError,
    InvalidUser,
    JobStatusType,
    NotFoundError,
    OrganizationMemberRole,
    ProjectType,
    PullRequestProvider,
    type AiAgentReviewItemSummary,
    type PossibleAbilities,
    type SessionUser,
} from '@lightdash/common';
import * as Sentry from '@sentry/node';
import {
    getInstallationToken,
    getPullRequest,
    getPullRequestComments,
    getPullRequestDiffFiles,
} from '../../clients/github/Github';
import { ProjectService } from '../../services/ProjectService/ProjectService';
import {
    AiAgentAdminService,
    getAiAgentReviewItemWritebackEligibility,
} from './AiAgentAdminService';
import {
    WRITEBACK_AGENT_ACCESS_CHECK_FAILED_MESSAGE,
    WRITEBACK_AGENT_ACCESS_REFUSED_MESSAGE,
} from './AiWritebackService/errors';

vi.mock('@sentry/node', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@sentry/node')>()),
    captureException: vi.fn(),
}));

vi.mock('../../clients/github/Github', () => ({
    getInstallationToken: vi.fn(),
    getPullRequest: vi.fn(),
    getPullRequestComments: vi.fn(),
    getPullRequestDiffFiles: vi.fn(),
}));

const NOW = new Date('2026-06-08T10:00:00.000Z');
const ORGANIZATION_UUID = '00000000-0000-0000-0000-000000000001';
const PROJECT_UUID = '00000000-0000-0000-0000-000000000002';
const AGENT_UUID = '00000000-0000-0000-0000-000000000003';
const USER_UUID = '00000000-0000-0000-0000-000000000004';
const REMEDIATION_UUID = '00000000-0000-0000-0000-000000000005';
const THREAD_UUID = '00000000-0000-0000-0000-000000000006';
const PROMPT_UUID = '00000000-0000-0000-0000-000000000007';
const PREVIEW_PROJECT_UUID = '00000000-0000-0000-0000-000000000008';
const PREVIEW_AGENT_UUID = '00000000-0000-0000-0000-000000000009';
const OTHER_PROJECT_UUID = '00000000-0000-0000-0000-000000000099';
const PREVIEW_THREAD_UUID = '00000000-0000-0000-0000-000000000010';
const COMPILE_JOB_UUID = '00000000-0000-0000-0000-000000000011';
const WORK_THREAD_UUID = '00000000-0000-0000-0000-000000000012';
const SITE_URL = 'https://app.lightdash.cloud';
const PR_URL = 'https://github.com/acme/dbt/pull/42';

const makeReviewItem = (
    overrides: Partial<AiAgentReviewItemSummary> = {},
): AiAgentReviewItemSummary => ({
    uuid: 'fingerprint-1',
    fingerprint: 'fingerprint-1',
    source: 'ai_finding',
    organizationUuid: 'org-1',
    projectUuid: 'project-1',
    agentUuid: 'agent-1',
    title: 'Missing metric',
    description: 'The agent could not answer because a metric was missing.',
    primaryRootCause: 'semantic_layer',
    priority: 'none',
    targetRefs: [],
    status: 'open',
    dismissedReason: null,
    ownerType: 'semantic_layer_owner',
    assignedToUserUuid: null,
    firstSeenAt: NOW,
    lastSeenAt: NOW,
    findingCount: 1,
    statusUpdatedAt: NOW,
    statusUpdatedByUserUuid: null,
    linkedIssueUrl: null,
    linkedPrUrl: null,
    prState: null,
    prWritebackStatus: null,
    prWritebackMessage: null,
    boardPosition: null,
    createdByUserUuid: null,
    projectContextEntry: null,
    sourceMemory: null,
    nominationReason: null,
    nominator: null,
    createdAt: NOW,
    updatedAt: NOW,
    writebackEligible: false,
    writebackEligibility: {
        eligible: false,
        reason: 'reviews_disabled',
        provider: null,
        strategy: null,
    },
    remediation: null,
    latestFinding: null,
    ...overrides,
});

const makeLatestFinding = (
    targetRefs: NonNullable<
        AiAgentReviewItemSummary['latestFinding']
    >['targetRefs'] = [
        {
            type: 'model',
            modelName: 'orders',
        },
    ],
): NonNullable<AiAgentReviewItemSummary['latestFinding']> => ({
    uuid: 'finding-1',
    promptUuid: PROMPT_UUID,
    threadUuid: THREAD_UUID,
    projectUuid: PROJECT_UUID,
    agentUuid: AGENT_UUID,
    subcategories: [],
    fixTargets: ['semantic_yaml_patch'],
    targetRefs,
    evidenceExcerpts: [],
    recommendation: null,
    projectContextEntry: null,
    skillProposal: null,
    createdAt: NOW,
});

const makeRemediation = (
    overrides: Partial<AiAgentReviewRemediation> = {},
): AiAgentReviewRemediation => ({
    uuid: REMEDIATION_UUID,
    fingerprint: 'fingerprint-1',
    organizationUuid: ORGANIZATION_UUID,
    sourceFindingUuid: 'finding-1',
    sourcePromptUuid: PROMPT_UUID,
    sourceThreadUuid: THREAD_UUID,
    sourceProjectUuid: PROJECT_UUID,
    sourceAgentUuid: AGENT_UUID,
    workThreadUuid: WORK_THREAD_UUID,
    pullRequestUuid: 'pull-request-1',
    linkedPrUrl: 'https://github.com/acme/dbt/pull/42',
    previewProjectUuid: null,
    previewAgentUuid: null,
    previewThreadUuid: null,
    status: 'pr_open',
    errorMessage: null,
    retryPrompt: 'Show revenue',
    createdByUserUuid: USER_UUID,
    resolvedByUserUuid: null,
    resolvedAt: null,
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
});

const makeAdminUser = (): SessionUser => ({
    userUuid: USER_UUID,
    email: 'admin@example.com',
    firstName: 'Admin',
    lastName: 'User',
    organizationUuid: ORGANIZATION_UUID,
    organizationName: 'Acme',
    organizationCreatedAt: NOW,
    userId: 1,
    role: OrganizationMemberRole.ADMIN,
    isTrackingAnonymized: false,
    isMarketingOptedIn: false,
    avatarUrl: null,
    avatarGradient: null,
    isSetupComplete: true,
    isActive: true,
    createdAt: NOW,
    updatedAt: NOW,
    timezone: null,
    ability: new Ability<PossibleAbilities>([
        { action: 'manage', subject: 'Organization' },
        {
            action: 'manage',
            subject: 'AiAgent',
            conditions: { organizationUuid: ORGANIZATION_UUID },
        },
        {
            action: 'manage',
            subject: 'OrganizationAiAgent',
            conditions: { organizationUuid: ORGANIZATION_UUID },
        },
        {
            action: 'view',
            subject: 'SourceCode',
            conditions: { organizationUuid: ORGANIZATION_UUID },
        },
        {
            action: 'manage',
            subject: 'SourceCode',
            conditions: { organizationUuid: ORGANIZATION_UUID },
        },
    ]),
    abilityRules: [],
});

const makeAiAdminWithoutSourceCodeUser = (): SessionUser => ({
    ...makeAdminUser(),
    ability: new Ability<PossibleAbilities>([
        {
            action: 'manage',
            subject: 'AiAgent',
            conditions: { organizationUuid: ORGANIZATION_UUID },
        },
        {
            action: 'manage',
            subject: 'OrganizationAiAgent',
            conditions: { organizationUuid: ORGANIZATION_UUID },
        },
    ]),
});

const makeDeveloperUser = (): SessionUser => ({
    ...makeAdminUser(),
    role: OrganizationMemberRole.DEVELOPER,
    ability: new Ability<PossibleAbilities>([
        {
            action: 'manage',
            subject: 'AiAgent',
            conditions: { organizationUuid: ORGANIZATION_UUID },
        },
        {
            action: 'manage',
            subject: 'OrganizationAiAgent',
            conditions: { organizationUuid: ORGANIZATION_UUID },
        },
        {
            action: 'view',
            subject: 'SourceCode',
            conditions: { organizationUuid: ORGANIZATION_UUID },
        },
        {
            action: 'manage',
            subject: 'SourceCode',
            conditions: { organizationUuid: ORGANIZATION_UUID },
        },
    ]),
});

// Project-scoped AI admin: org member, no org-level OrganizationAiAgent, only
// project-level manage:AiAgent on PROJECT_UUID. Should see only that project's
// resources. (manage implies view in CASL.)
const makeProjectUser = (): SessionUser => ({
    ...makeAdminUser(),
    role: OrganizationMemberRole.MEMBER,
    ability: new Ability<PossibleAbilities>([
        {
            action: 'manage',
            subject: 'AiAgent',
            conditions: {
                organizationUuid: ORGANIZATION_UUID,
                projectUuid: PROJECT_UUID,
            },
        },
    ]),
});

// Org interactive_viewer-like principal: holds org-wide VIEW of AiAgent and
// OrganizationAiAgent but no MANAGE anywhere. Must NOT receive org-wide admin
// reads (regression guard against the view-gated widening).
const makeOrgViewerUser = (): SessionUser => ({
    ...makeAdminUser(),
    role: OrganizationMemberRole.MEMBER,
    ability: new Ability<PossibleAbilities>([
        {
            action: 'view',
            subject: 'AiAgent',
            conditions: { organizationUuid: ORGANIZATION_UUID },
        },
        {
            action: 'view',
            subject: 'OrganizationAiAgent',
            conditions: { organizationUuid: ORGANIZATION_UUID },
        },
    ]),
});

const makeService = ({
    aiAgentModel = {},
    aiAgentReviewClassifierModel = {},
    aiAgentReviewNotificationModel = {},
    featureFlagService = {},
    aiOrganizationSettingsService = {},
    projectModel = {},
    projectService = {},
    schedulerClient = {},
    githubAppInstallationsModel = {},
    gitlabAppInstallationsModel = {},
    aiAgentService = {},
    pullRequestsModel = {},
    writebackPreviewService = {},
    jobModel = {},
    userModel = {},
    aiAgentReviewNotificationService = {},
    slackClient = {},
    agentActionLogModel = {},
    projectContextService = {},
}: {
    aiAgentModel?: Record<string, unknown>;
    aiAgentReviewClassifierModel?: Record<string, unknown>;
    aiAgentReviewNotificationModel?: Record<string, unknown>;
    featureFlagService?: Record<string, unknown>;
    aiOrganizationSettingsService?: Record<string, unknown>;
    projectModel?: Record<string, unknown>;
    projectService?: Record<string, unknown>;
    schedulerClient?: Record<string, unknown>;
    githubAppInstallationsModel?: Record<string, unknown>;
    gitlabAppInstallationsModel?: Record<string, unknown>;
    aiAgentService?: Record<string, unknown>;
    pullRequestsModel?: Record<string, unknown>;
    writebackPreviewService?: Record<string, unknown>;
    jobModel?: Record<string, unknown>;
    userModel?: Record<string, unknown>;
    aiAgentReviewNotificationService?: Record<string, unknown>;
    slackClient?: Record<string, unknown>;
    agentActionLogModel?: Record<string, unknown>;
    projectContextService?: Record<string, unknown>;
} = {}) =>
    new AiAgentAdminService({
        analytics: { track: vi.fn() },
        aiAgentModel: {
            createWebAppThreadWithPrompt: vi.fn().mockResolvedValue({
                threadUuid: PREVIEW_THREAD_UUID,
                promptUuid: 'prompt-uuid-1',
            }),
            updateThreadTitle: vi.fn().mockResolvedValue(undefined),
            getThreadMessages: vi.fn().mockResolvedValue([
                {
                    ai_prompt_uuid: 'prompt-uuid-1',
                    created_at: new Date(),
                },
            ]),
            getToolResultsForPrompt: vi
                .fn()
                .mockResolvedValueOnce([])
                .mockResolvedValue([
                    {
                        toolType: 'built-in' as const,
                        toolName: 'editDbtProject',
                        result: 'Opened a pull request.',
                        metadata: { status: 'success', prUrl: PR_URL },
                    },
                ]),
            ...aiAgentModel,
        },
        aiAgentReviewClassifierModel: {
            getReviewRemediation: vi.fn().mockResolvedValue(makeRemediation()),
            getReviewItem: vi.fn().mockResolvedValue(
                makeReviewItem({
                    title: 'Review revenue',
                    latestFinding: makeLatestFinding(),
                }),
            ),
            setReviewRemediationPreviewThread: vi
                .fn()
                .mockResolvedValue(undefined),
            updateReviewRemediationStatus: vi.fn().mockResolvedValue(undefined),
            getPromotedFingerprintScope: vi.fn().mockResolvedValue({
                projectUuid: PROJECT_UUID,
                agentUuid: AGENT_UUID,
            }),
            getReviewItemScope: vi.fn().mockResolvedValue({
                projectUuid: PROJECT_UUID,
                agentUuid: AGENT_UUID,
            }),
            updateReviewItemWritebackProgress: vi
                .fn()
                .mockResolvedValue(undefined),
            setReviewItemPrLink: vi.fn().mockResolvedValue(undefined),
            setReviewRemediationPullRequest: vi
                .fn()
                .mockResolvedValue(undefined),
            setReviewItemWritebackStatus: vi.fn().mockResolvedValue(undefined),
            createRemediationEvent: vi.fn().mockResolvedValue(undefined),
            listRemediationEvents: vi.fn().mockResolvedValue([]),
            createReviewItemEvent: vi.fn().mockResolvedValue(undefined),
            listReviewItemEvents: vi.fn().mockResolvedValue([]),
            upsertReviewItemState: vi.fn().mockResolvedValue(undefined),
            ensureReviewItemRow: vi.fn().mockResolvedValue(undefined),
            listUnlinkedReviewItemsForLinearExport: vi
                .fn()
                .mockResolvedValue([]),
            getThreadWritebackPullRequests: vi
                .fn()
                .mockResolvedValue(
                    new Map([
                        [WORK_THREAD_UUID, [{ prUrl: PR_URL, createdAt: NOW }]],
                    ]),
                ),
            findReviewRemediationByWorkThread: vi.fn().mockResolvedValue(null),
            ...aiAgentReviewClassifierModel,
        },
        aiAgentReviewNotificationModel: {
            getSettings: vi.fn().mockResolvedValue({
                organizationUuid: ORGANIZATION_UUID,
                enabled: false,
                slackChannelId: null,
                linearEnabled: false,
                linearTeamId: null,
                linearProjectId: null,
            }),
            upsertSettings: vi.fn().mockResolvedValue({
                organizationUuid: ORGANIZATION_UUID,
                enabled: true,
                slackChannelId: 'C123',
                linearEnabled: false,
                linearTeamId: null,
                linearProjectId: null,
            }),
            getLinearRouting: vi.fn().mockResolvedValue({
                organizationUuid: ORGANIZATION_UUID,
                applyToAllProjects: true,
                projectUuids: [],
                enabled: false,
                linearTeamId: null,
                linearProjectId: null,
            }),
            ...aiAgentReviewNotificationModel,
        },
        featureFlagService: {
            get: vi.fn().mockResolvedValue({ enabled: true }),
            ...featureFlagService,
        },
        aiOrganizationSettingsService: {
            isAiAgentReviewsEnabled: vi.fn().mockResolvedValue(true),
            ...aiOrganizationSettingsService,
        },
        projectModel: {
            get: vi.fn().mockRejectedValue(new Error('Project not found')),
            getPreviewAiAgentUuid: vi
                .fn()
                .mockResolvedValue(PREVIEW_AGENT_UUID),
            findExploreTableSummariesFromCache: vi.fn().mockResolvedValue({
                orders: {
                    name: 'orders',
                    baseTable: 'orders',
                    tables: {
                        orders: {
                            name: 'orders',
                            ymlPath: 'models/orders.yml',
                            dbtSourceUuid:
                                '00000000-0000-0000-0000-000000000013',
                        },
                    },
                },
            }),
            getAllByOrganizationUuid: vi.fn().mockResolvedValue([]),
            ...projectModel,
        },
        aiAgentService: {
            generateAgentThreadResponse: vi
                .fn()
                .mockResolvedValue('Opened a pull request.'),
            ...aiAgentService,
        },
        projectService: {
            scheduleCompileProject: vi
                .fn()
                .mockResolvedValue({ jobUuid: COMPILE_JOB_UUID }),
            canAccessAnalyticsProject: vi.fn().mockResolvedValue(true),
            hasOrganizationAnalyticsAccess: vi.fn().mockReturnValue(false),
            ...projectService,
        },
        projectContextService,
        agentActionLogModel: { insert: vi.fn(), ...agentActionLogModel },
        pullRequestsModel: {
            findByProjectAndUrl: vi
                .fn()
                .mockResolvedValue({ pullRequestUuid: 'pull-request-1' }),
            ...pullRequestsModel,
        },
        writebackPreviewService: {
            createPreviewForPullRequest: vi.fn().mockResolvedValue({
                previewProjectUuid: PREVIEW_PROJECT_UUID,
                previewUrl: `${SITE_URL}/projects/${PREVIEW_PROJECT_UUID}/home`,
                compileJobUuid: COMPILE_JOB_UUID,
            }),
            ...writebackPreviewService,
        },
        jobModel: {
            get: vi.fn().mockResolvedValue({ jobStatus: JobStatusType.DONE }),
            ...jobModel,
        },
        githubAppInstallationsModel: {
            getInstallationId: vi.fn().mockResolvedValue('installation-1'),
            findInstallationId: vi.fn().mockResolvedValue(undefined),
            ...githubAppInstallationsModel,
        },
        gitlabAppInstallationsModel: {
            findInstallationId: vi.fn().mockResolvedValue(undefined),
            ...gitlabAppInstallationsModel,
        },
        schedulerClient: {
            aiAgentReviewRemediationPreview: vi
                .fn()
                .mockResolvedValue(undefined),
            aiAgentReviewRemediationCompile: vi
                .fn()
                .mockResolvedValue({ jobId: 'job-1' }),
            aiAgentReviewRemediationRun: vi
                .fn()
                .mockResolvedValue({ jobId: 'job-1' }),
            ...schedulerClient,
        },
        userModel: {
            findSessionUserByUUID: vi.fn().mockResolvedValue(makeAdminUser()),
            findSessionUserAndOrgByUuid: vi
                .fn()
                .mockResolvedValue(makeAdminUser()),
            getUserDetailsByUuid: vi
                .fn()
                .mockResolvedValue({ organizationUuid: ORGANIZATION_UUID }),
            ...userModel,
        },
        aiAgentReviewNotificationService: {
            notifyAssigned: vi.fn().mockResolvedValue(undefined),
            createLinearIssues: vi.fn().mockResolvedValue(undefined),
            createJiraIssues: vi.fn().mockResolvedValue(undefined),
            ...aiAgentReviewNotificationService,
        },
        slackClient: {
            joinChannels: vi.fn().mockResolvedValue(undefined),
            ...slackClient,
        },
        lightdashConfig: {
            siteUrl: SITE_URL,
            appRuntime: { e2bApiKey: 'e2b-api-key' },
            ai: {
                copilot: {
                    providers: { anthropic: { apiKey: 'anthropic-api-key' } },
                },
            },
            aiWriteback: { legacyAnthropicApiKey: null },
        },
    } as unknown as ConstructorParameters<typeof AiAgentAdminService>[0]);

describe('AiAgentAdminService.getPromptActivity', () => {
    it('delegates to the model with bounded days', async () => {
        const findAdminPromptActivity = vi.fn().mockResolvedValue([
            { date: '2026-06-01', promptCount: 2 },
            { date: '2026-06-02', promptCount: 0 },
        ]);
        const service = makeService({
            aiAgentModel: { findAdminPromptActivity },
        });

        await expect(
            service.getPromptActivity(makeAdminUser(), PROJECT_UUID, 100),
        ).resolves.toEqual([
            { date: '2026-06-01', promptCount: 2 },
            { date: '2026-06-02', promptCount: 0 },
        ]);

        expect(findAdminPromptActivity).toHaveBeenCalledWith({
            organizationUuid: ORGANIZATION_UUID,
            projectUuid: PROJECT_UUID,
            days: 30,
        });
    });

    it('rejects non-admin users', async () => {
        const findAdminPromptActivity = vi.fn();
        const service = makeService({
            aiAgentModel: { findAdminPromptActivity },
        });
        const user = {
            ...makeAdminUser(),
            ability: new Ability<PossibleAbilities>([]),
        };

        await expect(
            service.getPromptActivity(user, PROJECT_UUID, 14),
        ).rejects.toThrow(
            'Insufficient permissions to access AI agent features',
        );
        expect(findAdminPromptActivity).not.toHaveBeenCalled();
    });
});

describe('AiAgentAdminService review access', () => {
    it('allows developers with manage:AiAgent to access reviews', async () => {
        const listReviewSignals = vi.fn().mockResolvedValue([]);
        const service = makeService({
            aiAgentReviewClassifierModel: { listReviewSignals },
        });

        await expect(
            service.listReviewSignals(makeDeveloperUser()),
        ).resolves.toEqual([]);
        expect(listReviewSignals).toHaveBeenCalledWith({
            organizationUuid: ORGANIZATION_UUID,
        });
    });

    it('forbids users without manage:AiAgent from reviews', async () => {
        const listReviewSignals = vi.fn();
        const service = makeService({
            aiAgentReviewClassifierModel: { listReviewSignals },
        });
        const user = {
            ...makeAdminUser(),
            role: OrganizationMemberRole.DEVELOPER,
            ability: new Ability<PossibleAbilities>([]),
        };

        await expect(service.listReviewSignals(user)).rejects.toThrow(
            'Insufficient permissions to access AI agent reviews',
        );
        expect(listReviewSignals).not.toHaveBeenCalled();
    });

    it('refuses to create an issue under a category that is never listed', async () => {
        const createManualReviewItem = vi.fn();
        const service = makeService({
            aiAgentReviewClassifierModel: { createManualReviewItem },
        });

        await expect(
            service.createReviewItem(makeAdminUser(), {
                title: 'Cannot pivot this chart',
                description: null,
                projectUuid: PROJECT_UUID,
                agentUuid: null,
                assignedToUserUuid: null,
                primaryRootCause: 'product_capability',
                priority: 'none',
                targetRefs: [],
            }),
        ).rejects.toThrow('not an available issue category');
        expect(createManualReviewItem).not.toHaveBeenCalled();
    });

    it('queues Linear and Jira exports for an issue created by hand', async () => {
        const createLinearIssues = vi.fn().mockResolvedValue(undefined);
        const createJiraIssues = vi.fn().mockResolvedValue(undefined);
        const service = makeService({
            aiAgentReviewClassifierModel: {
                createManualReviewItem: vi.fn().mockResolvedValue(
                    makeReviewItem({
                        fingerprint: 'fp-manual',
                        organizationUuid: ORGANIZATION_UUID,
                        projectUuid: PROJECT_UUID,
                    }),
                ),
            },
            projectModel: {
                get: vi
                    .fn()
                    .mockResolvedValue({ organizationUuid: ORGANIZATION_UUID }),
            },
            aiAgentReviewNotificationService: {
                createLinearIssues,
                createJiraIssues,
            },
        });

        await service.createReviewItem(makeAdminUser(), {
            title: 'Revenue metric double counts refunds',
            description: null,
            projectUuid: PROJECT_UUID,
            agentUuid: null,
            assignedToUserUuid: null,
            primaryRootCause: 'semantic_layer',
            priority: 'high',
            targetRefs: [],
        });

        const exportArgs = {
            organizationUuid: ORGANIZATION_UUID,
            projectUuid: PROJECT_UUID,
            fingerprints: ['fp-manual'],
            reviewRunUuid: null,
            userUuid: USER_UUID,
        };
        expect(createLinearIssues).toHaveBeenCalledWith(exportArgs);
        expect(createJiraIssues).toHaveBeenCalledWith(exportArgs);
    });

    it('forbids starting writeback without manage:SourceCode', async () => {
        const findExploreTableSummariesFromCache = vi.fn();
        const aiAgentReviewWriteback = vi.fn();
        const service = makeService({
            aiAgentReviewClassifierModel: {
                getReviewItem: vi.fn().mockResolvedValue(
                    makeReviewItem({
                        organizationUuid: ORGANIZATION_UUID,
                        projectUuid: PROJECT_UUID,
                        agentUuid: AGENT_UUID,
                    }),
                ),
            },
            projectModel: {
                get: vi.fn().mockResolvedValue({
                    organizationUuid: ORGANIZATION_UUID,
                    dbtConnection: { type: DbtProjectType.GITHUB },
                }),
                findExploreTableSummariesFromCache,
            },
            githubAppInstallationsModel: {
                findInstallationId: vi.fn().mockResolvedValue('installation-1'),
            },
            schedulerClient: { aiAgentReviewWriteback },
        });

        await expect(
            service.createReviewItemWriteback(
                makeAiAdminWithoutSourceCodeUser(),
                'fingerprint-1',
            ),
        ).rejects.toThrow(ForbiddenError);
        expect(findExploreTableSummariesFromCache).not.toHaveBeenCalled();
        expect(aiAgentReviewWriteback).not.toHaveBeenCalled();
    });

    it('reports writeback as blocked without manage:SourceCode', async () => {
        const reviewItem = makeReviewItem({
            organizationUuid: ORGANIZATION_UUID,
            projectUuid: PROJECT_UUID,
            agentUuid: AGENT_UUID,
        });
        const service = makeService({
            aiAgentReviewClassifierModel: {
                getReviewItem: vi.fn().mockResolvedValue(reviewItem),
                listReviewItems: vi.fn().mockResolvedValue([reviewItem]),
            },
            projectModel: {
                get: vi.fn().mockResolvedValue({
                    organizationUuid: ORGANIZATION_UUID,
                    dbtConnection: { type: DbtProjectType.GITHUB },
                }),
            },
            githubAppInstallationsModel: {
                findInstallationId: vi.fn().mockResolvedValue('installation-1'),
            },
        });
        const user = makeAiAdminWithoutSourceCodeUser();

        const [listResult, detailResult] = await Promise.all([
            service.listReviewItems(user),
            service.getReviewItem(user, 'fingerprint-1'),
        ]);

        expect(listResult[0].writebackEligibility).toEqual({
            eligible: false,
            reason: 'insufficient_source_code_access',
            strategy: 'semantic_layer',
            provider: PullRequestProvider.GITHUB,
        });
        expect(detailResult.writebackEligibility).toEqual(
            listResult[0].writebackEligibility,
        );
    });
});

describe('AiAgentAdminService memory promotion reconciliation', () => {
    const memoryReviewItem = () =>
        makeReviewItem({
            organizationUuid: ORGANIZATION_UUID,
            projectUuid: PROJECT_UUID,
            agentUuid: AGENT_UUID,
            source: 'memory',
            primaryRootCause: 'project_context',
            projectContextEntry: {
                op: 'create',
                id: null,
                kind: 'definition',
                content: 'Revenue means completed order revenue.',
                terms: ['revenue'],
                objects: [],
            },
            sourceMemory: {
                uuid: 'memory-1',
                slug: 'revenue-definition',
            },
            linkedPrUrl: PR_URL,
            prState: 'open',
        });

    beforeEach(() => {
        vi.clearAllMocks();
        vi.mocked(getInstallationToken).mockResolvedValue('token');
    });

    it('resolves a merged item and enqueues project context ingest', async () => {
        vi.mocked(getPullRequest).mockResolvedValue({
            state: 'closed',
            merged: true,
        } as Awaited<ReturnType<typeof getPullRequest>>);
        const reconcileReviewItemPrState = vi.fn().mockResolvedValue(undefined);
        const ingestProjectContext = vi.fn().mockResolvedValue(undefined);
        const service = makeService({
            aiAgentReviewClassifierModel: {
                listReviewItems: vi
                    .fn()
                    .mockResolvedValue([memoryReviewItem()]),
                reconcileReviewItemPrState,
            },
            projectModel: {
                get: vi.fn().mockResolvedValue({
                    organizationUuid: ORGANIZATION_UUID,
                    dbtConnection: { type: DbtProjectType.GITHUB },
                }),
            },
            githubAppInstallationsModel: {
                findInstallationId: vi.fn().mockResolvedValue('installation-1'),
            },
            schedulerClient: { ingestProjectContext },
        });

        const [item] = await service.listReviewItems(makeAdminUser());

        expect(reconcileReviewItemPrState).toHaveBeenCalledWith({
            fingerprint: 'fingerprint-1',
            organizationUuid: ORGANIZATION_UUID,
            status: 'resolved',
            prState: 'merged',
        });
        expect(ingestProjectContext).toHaveBeenCalledWith({
            projectUuid: PROJECT_UUID,
            organizationUuid: ORGANIZATION_UUID,
            userUuid: USER_UUID,
        });
        expect(item).toMatchObject({ status: 'resolved', prState: 'merged' });
    });

    it('does not ingest project context when the feature is disabled', async () => {
        vi.mocked(getPullRequest).mockResolvedValue({
            state: 'closed',
            merged: true,
        } as Awaited<ReturnType<typeof getPullRequest>>);
        const ingestProjectContext = vi.fn().mockResolvedValue(undefined);
        const service = makeService({
            aiAgentReviewClassifierModel: {
                listReviewItems: vi
                    .fn()
                    .mockResolvedValue([memoryReviewItem()]),
                reconcileReviewItemPrState: vi
                    .fn()
                    .mockResolvedValue(undefined),
            },
            projectModel: {
                get: vi.fn().mockResolvedValue({
                    organizationUuid: ORGANIZATION_UUID,
                    dbtConnection: { type: DbtProjectType.GITHUB },
                }),
            },
            githubAppInstallationsModel: {
                findInstallationId: vi.fn().mockResolvedValue('installation-1'),
            },
            schedulerClient: { ingestProjectContext },
            aiOrganizationSettingsService: {
                isAiAgentReviewsEnabled: vi.fn().mockResolvedValue(false),
            },
        });

        const [item] = await service.listReviewItems(makeAdminUser());

        expect(ingestProjectContext).not.toHaveBeenCalled();
        expect(item).toMatchObject({ status: 'resolved', prState: 'merged' });
    });

    it('reopens an item when its pull request closes without merging', async () => {
        vi.mocked(getPullRequest).mockResolvedValue({
            state: 'closed',
            merged: false,
        } as Awaited<ReturnType<typeof getPullRequest>>);
        const reconcileReviewItemPrState = vi.fn().mockResolvedValue(undefined);
        const ingestProjectContext = vi.fn().mockResolvedValue(undefined);
        const service = makeService({
            aiAgentReviewClassifierModel: {
                listReviewItems: vi
                    .fn()
                    .mockResolvedValue([memoryReviewItem()]),
                reconcileReviewItemPrState,
            },
            projectModel: {
                get: vi.fn().mockResolvedValue({
                    organizationUuid: ORGANIZATION_UUID,
                    dbtConnection: { type: DbtProjectType.GITHUB },
                }),
            },
            githubAppInstallationsModel: {
                findInstallationId: vi.fn().mockResolvedValue('installation-1'),
            },
            schedulerClient: { ingestProjectContext },
        });

        const [item] = await service.listReviewItems(makeAdminUser());

        expect(reconcileReviewItemPrState).toHaveBeenCalledWith({
            fingerprint: 'fingerprint-1',
            organizationUuid: ORGANIZATION_UUID,
            status: 'open',
            prState: 'closed',
        });
        expect(ingestProjectContext).not.toHaveBeenCalled();
        expect(item).toMatchObject({ status: 'open', prState: 'closed' });
    });
});

describe('AiAgentAdminService.getAllEvals', () => {
    it('rejects principals without manage access to any project', async () => {
        const service = makeService();

        await expect(service.getAllEvals(makeOrgViewerUser())).rejects.toThrow(
            'Insufficient permissions to access AI agent features',
        );
    });

    it('scopes project-scoped principals to their own projects', async () => {
        const findAdminEvalsPaginated = vi
            .fn()
            .mockResolvedValue({ data: { evals: [] } });
        const service = makeService({
            aiAgentModel: { findAdminEvalsPaginated },
            projectModel: {
                getAllByOrganizationUuid: vi.fn().mockResolvedValue([
                    { projectUuid: PROJECT_UUID, type: ProjectType.DEFAULT },
                    {
                        projectUuid: OTHER_PROJECT_UUID,
                        type: ProjectType.DEFAULT,
                    },
                ]),
            },
        });

        await service.getAllEvals(makeProjectUser(), undefined, {
            projectUuids: [PROJECT_UUID, OTHER_PROJECT_UUID],
        });

        expect(findAdminEvalsPaginated).toHaveBeenCalledWith(
            expect.objectContaining({
                organizationUuid: ORGANIZATION_UUID,
                filters: { projectUuids: [PROJECT_UUID] },
            }),
        );
    });

    it('returns an empty page without querying when the scope is empty', async () => {
        const findAdminEvalsPaginated = vi.fn();
        const service = makeService({
            aiAgentModel: { findAdminEvalsPaginated },
            projectModel: {
                getAllByOrganizationUuid: vi.fn().mockResolvedValue([
                    {
                        projectUuid: PROJECT_UUID,
                        type: ProjectType.DEFAULT,
                    },
                ]),
            },
        });

        const result = await service.getAllEvals(makeProjectUser(), undefined, {
            projectUuids: [OTHER_PROJECT_UUID],
        });

        expect(result).toEqual({ data: { evals: [] } });
        expect(findAdminEvalsPaginated).not.toHaveBeenCalled();
    });

    it('passes pagination, filters and sort through for org admins', async () => {
        const findAdminEvalsPaginated = vi
            .fn()
            .mockResolvedValue({ data: { evals: [] } });
        const service = makeService({
            aiAgentModel: { findAdminEvalsPaginated },
        });

        await service.getAllEvals(
            makeAdminUser(),
            { page: 2, pageSize: 25 },
            { agentUuids: ['agent-1'], search: 'regression' },
            { field: 'title', direction: 'asc' },
        );

        expect(findAdminEvalsPaginated).toHaveBeenCalledWith({
            organizationUuid: ORGANIZATION_UUID,
            paginateArgs: { page: 2, pageSize: 25 },
            filters: { agentUuids: ['agent-1'], search: 'regression' },
            excludedProjectUuids: [],
            sort: { field: 'title', direction: 'asc' },
        });
    });
});

describe('AiAgentAdminService managed analytics scope', () => {
    const ANALYTICS_PROJECT_UUID = '00000000-0000-0000-0000-0000000000a1';
    const projectModel = {
        getAllByOrganizationUuid: vi.fn().mockResolvedValue([
            {
                projectUuid: PROJECT_UUID,
                type: ProjectType.DEFAULT,
                provisioningSource: null,
            },
            {
                projectUuid: ANALYTICS_PROJECT_UUID,
                type: ProjectType.DEFAULT,
                provisioningSource: 'analytics',
            },
        ]),
    };
    // The real managed analytics guard, with managed analytics turned on.
    const realProjectService = () => {
        const real: ProjectService = Object.assign(
            Object.create(ProjectService.prototype),
            {
                isAnalyticsProjectEnabled: () => true,
                logger: { debug: vi.fn() },
            },
        );
        return {
            canAccessAnalyticsProject:
                real.canAccessAnalyticsProject.bind(real),
            hasOrganizationAnalyticsAccess:
                real.hasOrganizationAnalyticsAccess.bind(real),
        };
    };
    // An org developer: manages AI agents org-wide, cannot read managed analytics.
    const projectService = {
        canAccessAnalyticsProject: vi.fn(
            async (
                _user: SessionUser,
                project: { provisioningSource: string },
            ) => project.provisioningSource !== 'analytics',
        ),
    };

    it('excludes analytics threads without narrowing to a project list', async () => {
        const findAdminThreadsPaginated = vi
            .fn()
            .mockResolvedValue({ data: { threads: [] } });
        const service = makeService({
            aiAgentModel: { findAdminThreadsPaginated },
            projectModel,
            projectService,
        });

        await service.getAllThreads(makeDeveloperUser());

        expect(findAdminThreadsPaginated).toHaveBeenCalledWith(
            expect.objectContaining({
                filters: undefined,
                excludedProjectUuids: [ANALYTICS_PROJECT_UUID],
            }),
        );
    });

    it('drops an explicitly requested analytics project', async () => {
        const findAdminThreadsPaginated = vi.fn();
        const service = makeService({
            aiAgentModel: { findAdminThreadsPaginated },
            projectModel,
            projectService,
        });

        const result = await service.getAllThreads(
            makeDeveloperUser(),
            undefined,
            { projectUuids: [ANALYTICS_PROJECT_UUID] },
        );

        expect(result).toEqual({ data: { threads: [] } });
        expect(findAdminThreadsPaginated).not.toHaveBeenCalled();
    });

    it('hides the analytics agent', async () => {
        const service = makeService({
            aiAgentModel: {
                findAllAgents: vi.fn().mockResolvedValue([
                    { uuid: 'agent-1', projectUuid: PROJECT_UUID },
                    {
                        uuid: 'analytics-agent',
                        projectUuid: ANALYTICS_PROJECT_UUID,
                    },
                ]),
            },
            projectModel,
            projectService,
        });

        const agents = await service.listAgents(makeDeveloperUser());

        expect(agents.map((agent) => agent.uuid)).toEqual(['agent-1']);
    });

    it('keeps MCP activity that has no project', async () => {
        const findActivityPaginated = vi.fn().mockResolvedValue({ data: [] });
        const getActivityStats = vi.fn().mockResolvedValue({});
        const service = makeService({ projectModel, projectService });
        Object.assign(service, {
            mcpToolCallModel: { findActivityPaginated, getActivityStats },
        });

        await service.getMcpActivity(makeDeveloperUser());
        await service.getMcpActivityStats(makeDeveloperUser());

        const unfilteredExceptAnalytics = expect.objectContaining({
            filters: undefined,
            excludedProjectUuids: [ANALYTICS_PROJECT_UUID],
        });
        expect(findActivityPaginated).toHaveBeenCalledWith(
            unfilteredExceptAnalytics,
        );
        expect(getActivityStats).toHaveBeenCalledWith(
            unfilteredExceptAnalytics,
        );
    });

    it('keeps review items that have no project and drops analytics ones', async () => {
        const service = makeService({
            aiAgentReviewClassifierModel: {
                listReviewItems: vi.fn().mockResolvedValue([
                    makeReviewItem({ uuid: 'no-project', projectUuid: null }),
                    makeReviewItem({
                        uuid: 'analytics',
                        projectUuid: ANALYTICS_PROJECT_UUID,
                    }),
                    makeReviewItem({ uuid: 'regular' }),
                ]),
            },
            projectModel,
            projectService,
        });

        const items = await service.listReviewItems(makeDeveloperUser());

        expect(items.map((item) => item.uuid)).toEqual([
            'no-project',
            'regular',
        ]);
    });

    describe('thread dump', () => {
        const makeDumpService = (projectUuid: string) => {
            const getAgent = vi.fn().mockResolvedValue(null);
            const service = makeService({
                aiAgentModel: {
                    findThreadForDump: vi.fn().mockResolvedValue({
                        thread: {
                            threadUuid: 'thread-1',
                            projectUuid,
                            agentUuid: 'agent-1',
                        },
                        turns: [],
                    }),
                    getAgent,
                },
                projectModel,
                projectService,
            });
            Object.assign(service, {
                lightdashConfig: {
                    ai: { copilot: { threadDumpEnabled: true } },
                },
            });
            return { service, getAgent };
        };

        it('refuses an analytics thread', async () => {
            const { service, getAgent } = makeDumpService(
                ANALYTICS_PROJECT_UUID,
            );

            await expect(
                service.getThreadDump(makeDeveloperUser(), 'thread-1'),
            ).rejects.toThrow(ForbiddenError);
            expect(getAgent).not.toHaveBeenCalled();
        });

        it('still dumps a thread from another project', async () => {
            const { service } = makeDumpService(PROJECT_UUID);

            await expect(
                service.getThreadDump(makeDeveloperUser(), 'thread-1'),
            ).resolves.toMatchObject({
                threadUuid: 'thread-1',
                projectUuid: PROJECT_UUID,
            });
        });
    });

    it('gives an org admin the org-wide scope without looking up projects', async () => {
        const findAdminThreadsPaginated = vi
            .fn()
            .mockResolvedValue({ data: { threads: [] } });
        const getAllByOrganizationUuid = vi.fn();
        const service = makeService({
            aiAgentModel: { findAdminThreadsPaginated },
            projectModel: { getAllByOrganizationUuid },
            projectService: realProjectService(),
        });

        await service.getAllThreads(makeAdminUser());

        expect(getAllByOrganizationUuid).not.toHaveBeenCalled();
        expect(findAdminThreadsPaginated).toHaveBeenCalledWith(
            expect.objectContaining({
                filters: undefined,
                excludedProjectUuids: [],
            }),
        );
    });

    it('excludes the analytics project for a real org developer', async () => {
        const findAdminThreadsPaginated = vi
            .fn()
            .mockResolvedValue({ data: { threads: [] } });
        const service = makeService({
            aiAgentModel: { findAdminThreadsPaginated },
            projectModel,
            projectService: realProjectService(),
        });

        await service.getAllThreads({
            ...makeAdminUser(),
            role: OrganizationMemberRole.DEVELOPER,
            ability: defineUserAbility(
                {
                    organizationUuid: ORGANIZATION_UUID,
                    userUuid: USER_UUID,
                    role: OrganizationMemberRole.DEVELOPER,
                },
                [],
            ),
        });

        expect(findAdminThreadsPaginated).toHaveBeenCalledWith(
            expect.objectContaining({
                excludedProjectUuids: [ANALYTICS_PROJECT_UUID],
            }),
        );
    });
});

describe('AiAgentAdminService.getEvalPrompts', () => {
    const projectModel = {
        getAllByOrganizationUuid: vi.fn().mockResolvedValue([
            { projectUuid: PROJECT_UUID, type: ProjectType.DEFAULT },
            { projectUuid: OTHER_PROJECT_UUID, type: ProjectType.DEFAULT },
        ]),
    };

    it('rejects principals without manage access to any project', async () => {
        const service = makeService();

        await expect(
            service.getEvalPrompts(makeOrgViewerUser(), 'eval-1'),
        ).rejects.toThrow(
            'Insufficient permissions to access AI agent features',
        );
    });

    it('throws not found when the eval is not in the organization', async () => {
        const service = makeService({
            aiAgentModel: {
                findAdminEvalPrompts: vi.fn().mockResolvedValue(null),
            },
        });

        await expect(
            service.getEvalPrompts(makeAdminUser(), 'eval-1'),
        ).rejects.toThrow('Evaluation not found');
    });

    it("forbids a project-scoped user from another project's eval", async () => {
        const service = makeService({
            aiAgentModel: {
                findAdminEvalPrompts: vi.fn().mockResolvedValue({
                    projectUuid: OTHER_PROJECT_UUID,
                    prompts: [],
                }),
            },
            projectModel,
        });

        await expect(
            service.getEvalPrompts(makeProjectUser(), 'eval-1'),
        ).rejects.toThrow(
            'Insufficient permissions to access this AI agent resource',
        );
    });

    it('returns prompts for an eval in the principal scope', async () => {
        const prompts = [
            {
                evalPromptUuid: 'prompt-1',
                prompt: 'What was revenue last month?',
                expectedResponse: null,
                threadUuid: null,
                createdAt: new Date(),
            },
        ];
        const service = makeService({
            aiAgentModel: {
                findAdminEvalPrompts: vi.fn().mockResolvedValue({
                    projectUuid: PROJECT_UUID,
                    prompts,
                }),
            },
            projectModel,
        });

        await expect(
            service.getEvalPrompts(makeProjectUser(), 'eval-1'),
        ).resolves.toEqual({ prompts });
    });
});

describe('AiAgentAdminService.updateReviewItemAssignee', () => {
    it('notifies the assignee after the model write succeeds', async () => {
        const notifyAssigned = vi.fn().mockResolvedValue(undefined);
        const updateReviewItemAssignee = vi.fn().mockResolvedValue(undefined);
        const service = makeService({
            aiAgentReviewClassifierModel: {
                updateReviewItemAssignee,
                getReviewItem: vi.fn().mockResolvedValue(
                    makeReviewItem({
                        organizationUuid: ORGANIZATION_UUID,
                        projectUuid: PROJECT_UUID,
                    }),
                ),
            },
            aiAgentReviewNotificationService: { notifyAssigned },
        });

        await service.updateReviewItemAssignee(
            makeDeveloperUser(),
            'fingerprint-1',
            'user-2',
        );

        expect(notifyAssigned).toHaveBeenCalledWith({
            organizationUuid: ORGANIZATION_UUID,
            projectUuid: PROJECT_UUID,
            fingerprint: 'fingerprint-1',
            assigneeUserUuid: 'user-2',
            actorUserUuid: USER_UUID,
        });
    });
});

describe('AiAgentAdminService issue activity', () => {
    it('records status_changed only when the status actually changes', async () => {
        const createReviewItemEvent = vi.fn().mockResolvedValue(undefined);
        const service = makeService({
            aiAgentReviewClassifierModel: {
                createReviewItemEvent,
                getReviewItem: vi
                    .fn()
                    .mockResolvedValue(makeReviewItem({ status: 'open' })),
            },
        });

        await service.updateReviewItemStatus(makeAdminUser(), 'fingerprint-1', {
            status: 'in_progress',
            dismissedReason: null,
        });

        expect(createReviewItemEvent).toHaveBeenCalledWith(
            expect.objectContaining({
                fingerprint: 'fingerprint-1',
                event: expect.objectContaining({
                    eventType: 'status_changed',
                }),
                createdByUserUuid: USER_UUID,
            }),
        );
    });

    it('does not record status_changed when the status is unchanged', async () => {
        const createReviewItemEvent = vi.fn().mockResolvedValue(undefined);
        const service = makeService({
            aiAgentReviewClassifierModel: {
                createReviewItemEvent,
                getReviewItem: vi
                    .fn()
                    .mockResolvedValue(makeReviewItem({ status: 'open' })),
            },
        });

        await service.updateReviewItemStatus(makeAdminUser(), 'fingerprint-1', {
            status: 'open',
            dismissedReason: null,
        });

        expect(createReviewItemEvent).not.toHaveBeenCalledWith(
            expect.objectContaining({
                event: expect.objectContaining({
                    eventType: 'status_changed',
                }),
            }),
        );
    });

    it('records assignee_changed when the assignee changes', async () => {
        const createReviewItemEvent = vi.fn().mockResolvedValue(undefined);
        const service = makeService({
            aiAgentReviewClassifierModel: {
                createReviewItemEvent,
                updateReviewItemAssignee: vi.fn().mockResolvedValue(undefined),
                getReviewItem: vi
                    .fn()
                    .mockResolvedValue(
                        makeReviewItem({ assignedToUserUuid: null }),
                    ),
            },
        });

        await service.updateReviewItemAssignee(
            makeAdminUser(),
            'fingerprint-1',
            'user-2',
        );

        expect(createReviewItemEvent).toHaveBeenCalledWith(
            expect.objectContaining({
                fingerprint: 'fingerprint-1',
                event: expect.objectContaining({
                    eventType: 'assignee_changed',
                }),
                createdByUserUuid: USER_UUID,
            }),
        );
    });

    it('merges issue + remediation events sorted by occurredAt', async () => {
        const service = makeService({
            aiAgentReviewClassifierModel: {
                getReviewItem: vi
                    .fn()
                    .mockResolvedValue(
                        makeReviewItem({ remediation: makeRemediation() }),
                    ),
                listReviewItemEvents: vi.fn().mockResolvedValue([
                    {
                        uuid: 'i1',
                        fingerprint: 'fingerprint-1',
                        occurredAt: new Date('2026-06-24T09:00:00Z'),
                        createdByUserUuid: 'u1',
                        eventType: 'created',
                        payload: { rootCause: 'semantic_layer' },
                    },
                ]),
                listRemediationEvents: vi.fn().mockResolvedValue([
                    {
                        uuid: 'r1',
                        remediationUuid: REMEDIATION_UUID,
                        occurredAt: new Date('2026-06-24T10:00:00Z'),
                        createdByUserUuid: null,
                        eventType: 'pr_opened',
                        payload: { prUrl: 'x', prNumber: 1 },
                    },
                ]),
            },
        });

        const activity = await service.getReviewItemActivity(
            makeAdminUser(),
            'fingerprint-1',
        );

        expect(activity.events.map((e) => [e.kind, e.eventType])).toEqual([
            ['issue', 'created'],
            ['remediation', 'pr_opened'],
        ]);
    });

    it('returns issue events even with no remediation', async () => {
        const service = makeService({
            aiAgentReviewClassifierModel: {
                getReviewItem: vi
                    .fn()
                    .mockResolvedValue(makeReviewItem({ remediation: null })),
                listReviewItemEvents: vi.fn().mockResolvedValue([
                    {
                        uuid: 'i1',
                        fingerprint: 'fingerprint-1',
                        occurredAt: new Date('2026-06-24T09:00:00Z'),
                        createdByUserUuid: 'u1',
                        eventType: 'status_changed',
                        payload: {
                            from: 'open',
                            to: 'resolved',
                            dismissedReason: null,
                        },
                    },
                ]),
            },
        });

        const activity = await service.getReviewItemActivity(
            makeAdminUser(),
            'fingerprint-1',
        );

        expect(activity.events).toHaveLength(1);
        expect(activity.events[0].kind).toBe('issue');
        expect(activity.liveState).toBeNull();
    });
});

describe('AiAgentAdminService review notification settings', () => {
    it('allows developers to read settings', async () => {
        const getSettings = vi.fn().mockResolvedValue({
            organizationUuid: ORGANIZATION_UUID,
            enabled: true,
            slackChannelId: 'C123',
            linearEnabled: false,
            linearTeamId: null,
            linearProjectId: null,
        });
        const service = makeService({
            aiAgentReviewNotificationModel: { getSettings },
        });

        await expect(
            service.getReviewNotificationSettings(makeDeveloperUser()),
        ).resolves.toEqual({
            organizationUuid: ORGANIZATION_UUID,
            enabled: true,
            slackChannelId: 'C123',
            linearEnabled: false,
            linearTeamId: null,
            linearProjectId: null,
        });
        expect(getSettings).toHaveBeenCalledWith(ORGANIZATION_UUID);
    });

    it('forbids developers from updating settings', async () => {
        const upsertSettings = vi.fn();
        const service = makeService({
            aiAgentReviewNotificationModel: { upsertSettings },
        });

        await expect(
            service.updateReviewNotificationSettings(makeDeveloperUser(), {
                enabled: true,
                slackChannelId: 'C123',
                linearEnabled: false,
                linearTeamId: null,
                linearProjectId: null,
            }),
        ).rejects.toThrow(
            'Insufficient permissions to access organization-wide AI agent data',
        );
        expect(upsertSettings).not.toHaveBeenCalled();
    });

    it('joins the configured channel so the app can post to it', async () => {
        const joinChannels = vi.fn().mockResolvedValue(undefined);
        const service = makeService({ slackClient: { joinChannels } });

        await service.updateReviewNotificationSettings(makeAdminUser(), {
            enabled: true,
            slackChannelId: 'C123',
            linearEnabled: false,
            linearTeamId: null,
            linearProjectId: null,
        });

        expect(joinChannels).toHaveBeenCalledWith(ORGANIZATION_UUID, ['C123']);
    });

    it('does not join a channel when notifications are disabled', async () => {
        const joinChannels = vi.fn().mockResolvedValue(undefined);
        const service = makeService({
            slackClient: { joinChannels },
            aiAgentReviewNotificationModel: {
                upsertSettings: vi.fn().mockResolvedValue({
                    organizationUuid: ORGANIZATION_UUID,
                    enabled: false,
                    slackChannelId: 'C123',
                    linearEnabled: false,
                    linearTeamId: null,
                    linearProjectId: null,
                }),
            },
        });

        await service.updateReviewNotificationSettings(makeAdminUser(), {
            enabled: false,
            slackChannelId: 'C123',
            linearEnabled: false,
            linearTeamId: null,
            linearProjectId: null,
        });

        expect(joinChannels).not.toHaveBeenCalled();
    });

    it('preserves Linear settings for legacy update requests', async () => {
        const upsertSettings = vi.fn().mockResolvedValue({
            organizationUuid: ORGANIZATION_UUID,
            enabled: true,
            slackChannelId: 'C123',
            linearEnabled: true,
            linearTeamId: 'team-1',
            linearProjectId: 'project-1',
        });
        const service = makeService({
            aiAgentReviewNotificationModel: {
                getSettings: vi.fn().mockResolvedValue({
                    organizationUuid: ORGANIZATION_UUID,
                    enabled: false,
                    slackChannelId: null,
                    linearEnabled: true,
                    linearTeamId: 'team-1',
                    linearProjectId: 'project-1',
                }),
                upsertSettings,
            },
        });

        await service.updateReviewNotificationSettings(makeAdminUser(), {
            enabled: true,
            slackChannelId: 'C123',
        });

        expect(upsertSettings).toHaveBeenCalledWith(ORGANIZATION_UUID, {
            enabled: true,
            slackChannelId: 'C123',
            linearEnabled: true,
            linearTeamId: 'team-1',
            linearProjectId: 'project-1',
        });
    });

    it('requires a Linear team when Linear issue creation is enabled', async () => {
        const service = makeService();

        await expect(
            service.updateReviewNotificationSettings(makeAdminUser(), {
                enabled: false,
                slackChannelId: null,
                linearEnabled: true,
                linearTeamId: null,
                linearProjectId: null,
            }),
        ).rejects.toThrow('A Linear team is required to create review issues');
    });

    it('saves Linear routing for one Lightdash project', async () => {
        const upsertLinearDestination = vi
            .fn()
            .mockImplementation((value) => Promise.resolve(value));
        const service = makeService({
            projectModel: {
                get: vi.fn().mockResolvedValue({
                    projectUuid: PROJECT_UUID,
                    organizationUuid: ORGANIZATION_UUID,
                }),
            },
            aiAgentReviewNotificationModel: { upsertLinearDestination },
        });

        await service.updateReviewLinearDestination(
            makeAdminUser(),
            PROJECT_UUID,
            {
                enabled: true,
                linearTeamId: 'team-1',
                linearProjectId: 'linear-project-1',
            },
        );

        expect(upsertLinearDestination).toHaveBeenCalledWith(
            ORGANIZATION_UUID,
            PROJECT_UUID,
            {
                enabled: true,
                linearTeamId: 'team-1',
                linearProjectId: 'linear-project-1',
            },
        );
    });

    it('requires a team when a project destination is enabled', async () => {
        const service = makeService({
            projectModel: {
                get: vi.fn().mockResolvedValue({
                    projectUuid: PROJECT_UUID,
                    organizationUuid: ORGANIZATION_UUID,
                }),
            },
        });

        await expect(
            service.updateReviewLinearDestination(
                makeAdminUser(),
                PROJECT_UUID,
                {
                    enabled: true,
                    linearTeamId: null,
                    linearProjectId: null,
                },
            ),
        ).rejects.toThrow('A Linear team is required to create review issues');
    });

    it('saves Linear routing for every project', async () => {
        const upsertLinearRouting = vi
            .fn()
            .mockImplementation((value) => Promise.resolve(value));
        const service = makeService({
            aiAgentReviewNotificationModel: { upsertLinearRouting },
        });

        await service.updateReviewLinearRouting(makeAdminUser(), {
            applyToAllProjects: true,
            projectUuids: [],
            enabled: true,
            linearTeamId: 'team-1',
            linearProjectId: 'linear-project-1',
        });

        expect(upsertLinearRouting).toHaveBeenCalledWith(ORGANIZATION_UUID, {
            applyToAllProjects: true,
            projectUuids: [],
            enabled: true,
            linearTeamId: 'team-1',
            linearProjectId: 'linear-project-1',
        });
    });

    it('saves Linear routing for selected projects', async () => {
        const upsertLinearRouting = vi
            .fn()
            .mockImplementation((value) => Promise.resolve(value));
        const getAllByOrganizationUuid = vi
            .fn()
            .mockResolvedValue([
                { projectUuid: PROJECT_UUID },
                { projectUuid: OTHER_PROJECT_UUID },
            ]);
        const service = makeService({
            projectModel: { getAllByOrganizationUuid },
            aiAgentReviewNotificationModel: { upsertLinearRouting },
        });

        await service.updateReviewLinearRouting(makeAdminUser(), {
            applyToAllProjects: false,
            projectUuids: [PROJECT_UUID, OTHER_PROJECT_UUID],
            enabled: true,
            linearTeamId: 'team-1',
            linearProjectId: null,
        });

        expect(getAllByOrganizationUuid).toHaveBeenCalledWith(
            ORGANIZATION_UUID,
        );
        expect(upsertLinearRouting).toHaveBeenCalledWith(ORGANIZATION_UUID, {
            applyToAllProjects: false,
            projectUuids: [PROJECT_UUID, OTHER_PROJECT_UUID],
            enabled: true,
            linearTeamId: 'team-1',
            linearProjectId: null,
        });
    });

    it('rejects selected-project routing when no projects are chosen', async () => {
        const upsertLinearRouting = vi.fn();
        const service = makeService({
            aiAgentReviewNotificationModel: { upsertLinearRouting },
        });

        await expect(
            service.updateReviewLinearRouting(makeAdminUser(), {
                applyToAllProjects: false,
                projectUuids: [],
                enabled: true,
                linearTeamId: 'team-1',
                linearProjectId: null,
            }),
        ).rejects.toThrow(
            'Select at least one project or apply Linear issues to all projects',
        );
        expect(upsertLinearRouting).not.toHaveBeenCalled();
    });

    it('rejects an on-demand export when Linear is not enabled', async () => {
        const service = makeService();

        await expect(
            service.backfillReviewLinearIssues(makeAdminUser()),
        ).rejects.toThrow(
            'Enable Linear issues and choose a team before exporting existing findings',
        );
    });

    it('queues Linear issues for existing findings on demand', async () => {
        const createLinearIssues = vi.fn().mockResolvedValue(undefined);
        const service = makeService({
            aiAgentReviewClassifierModel: {
                listUnlinkedReviewItemsForLinearExport: vi
                    .fn()
                    .mockResolvedValue([
                        { fingerprint: 'fp-1', projectUuid: PROJECT_UUID },
                    ]),
            },
            aiAgentReviewNotificationModel: {
                getLinearRouting: vi.fn().mockResolvedValue({
                    organizationUuid: ORGANIZATION_UUID,
                    applyToAllProjects: false,
                    projectUuids: [PROJECT_UUID],
                    enabled: true,
                    linearTeamId: 'team-1',
                    linearProjectId: null,
                }),
            },
            aiAgentReviewNotificationService: { createLinearIssues },
        });

        await expect(
            service.backfillReviewLinearIssues(makeAdminUser()),
        ).resolves.toEqual({ queuedCount: 1 });
        expect(createLinearIssues).toHaveBeenCalledWith({
            organizationUuid: ORGANIZATION_UUID,
            projectUuid: PROJECT_UUID,
            fingerprints: ['fp-1'],
            reviewRunUuid: null,
            userUuid: USER_UUID,
        });
    });

    describe('ignores organization and project ids sent in the body', () => {
        const foreignIds = {
            organizationUuid: '00000000-0000-0000-0000-0000000000aa',
            projectUuid: '00000000-0000-0000-0000-0000000000bb',
        };
        const routing = {
            ...foreignIds,
            applyToAllProjects: true,
            projectUuids: [],
            enabled: false,
        };

        it.each([
            {
                upsert: 'upsertSettings',
                update: (service: AiAgentAdminService) =>
                    service.updateReviewNotificationSettings(makeAdminUser(), {
                        ...foreignIds,
                        enabled: false,
                        slackChannelId: null,
                    }),
                trustedIds: [ORGANIZATION_UUID],
            },
            {
                upsert: 'upsertLinearRouting',
                update: (service: AiAgentAdminService) =>
                    service.updateReviewLinearRouting(makeAdminUser(), {
                        ...routing,
                        linearTeamId: null,
                        linearProjectId: null,
                    }),
                trustedIds: [ORGANIZATION_UUID],
            },
            {
                upsert: 'upsertJiraRouting',
                update: (service: AiAgentAdminService) =>
                    service.updateReviewJiraRouting(makeAdminUser(), {
                        ...routing,
                        jiraProjectId: null,
                        jiraIssueTypeId: null,
                    }),
                trustedIds: [ORGANIZATION_UUID],
            },
            {
                upsert: 'upsertLinearDestination',
                update: (service: AiAgentAdminService) =>
                    service.updateReviewLinearDestination(
                        makeAdminUser(),
                        PROJECT_UUID,
                        {
                            ...foreignIds,
                            enabled: false,
                            linearTeamId: null,
                            linearProjectId: null,
                        },
                    ),
                trustedIds: [ORGANIZATION_UUID, PROJECT_UUID],
            },
            {
                upsert: 'upsertJiraDestination',
                update: (service: AiAgentAdminService) =>
                    service.updateReviewJiraDestination(
                        makeAdminUser(),
                        PROJECT_UUID,
                        {
                            ...foreignIds,
                            enabled: false,
                            jiraProjectId: null,
                            jiraIssueTypeId: null,
                        },
                    ),
                trustedIds: [ORGANIZATION_UUID, PROJECT_UUID],
            },
        ])('$upsert', async ({ upsert, update, trustedIds }) => {
            const upsertFn = vi.fn().mockResolvedValue({ enabled: false });
            const service = makeService({
                projectModel: {
                    get: vi.fn().mockResolvedValue({
                        projectUuid: PROJECT_UUID,
                        organizationUuid: ORGANIZATION_UUID,
                    }),
                },
                aiAgentReviewNotificationModel: { [upsert]: upsertFn },
            });

            await update(service);

            expect(upsertFn).toHaveBeenCalledWith(
                ...trustedIds,
                expect.anything(),
            );
        });
    });
});

describe('getAiAgentReviewItemWritebackEligibility', () => {
    it.each([true, false])(
        'uses the Bitbucket project token without an app installation (token: %s)',
        (hasProjectToken) => {
            expect(
                getAiAgentReviewItemWritebackEligibility({
                    item: makeReviewItem(),
                    reviewsEnabled: true,
                    projectContextEnabled: false,
                    projectAccess: {
                        provider: PullRequestProvider.BITBUCKET,
                        hasProjectToken,
                    },
                    hasSemanticWritebackConfig: true,
                    sourceThreadHasWritebackPr: false,
                }),
            ).toEqual({
                eligible: hasProjectToken,
                provider: PullRequestProvider.BITBUCKET,
                strategy: 'semantic_layer',
                reason: hasProjectToken ? null : 'bitbucket_token_missing',
            });
        },
    );

    it('does not enable Bitbucket project-context writeback', () => {
        expect(
            getAiAgentReviewItemWritebackEligibility({
                item: makeReviewItem({
                    source: 'manual',
                    primaryRootCause: 'project_context',
                }),
                reviewsEnabled: true,
                projectContextEnabled: true,
                projectAccess: {
                    provider: PullRequestProvider.BITBUCKET,
                    hasProjectToken: true,
                },
                hasSemanticWritebackConfig: true,
                sourceThreadHasWritebackPr: false,
            }),
        ).toMatchObject({
            eligible: false,
            reason: 'unsupported_source_control',
        });
    });

    it('allows semantic layer writeback on GitHub when configured', () => {
        expect(
            getAiAgentReviewItemWritebackEligibility({
                item: makeReviewItem(),
                reviewsEnabled: true,
                projectContextEnabled: false,
                projectAccess: {
                    provider: PullRequestProvider.GITHUB,
                    hasGitAppInstallation: true,
                },
                hasSemanticWritebackConfig: true,
                sourceThreadHasWritebackPr: false,
            }),
        ).toEqual({
            eligible: true,
            provider: PullRequestProvider.GITHUB,
            strategy: 'semantic_layer',
            reason: null,
        });
    });

    it('allows semantic layer writeback on GitLab when configured', () => {
        expect(
            getAiAgentReviewItemWritebackEligibility({
                item: makeReviewItem(),
                reviewsEnabled: true,
                projectContextEnabled: false,
                projectAccess: {
                    provider: PullRequestProvider.GITLAB,
                    hasGitAppInstallation: true,
                },
                hasSemanticWritebackConfig: true,
                sourceThreadHasWritebackPr: false,
            }),
        ).toEqual({
            eligible: true,
            provider: PullRequestProvider.GITLAB,
            strategy: 'semantic_layer',
            reason: null,
        });
    });

    it('allows manual project context writeback without a generated finding entry', () => {
        expect(
            getAiAgentReviewItemWritebackEligibility({
                item: makeReviewItem({
                    source: 'manual',
                    latestFinding: null,
                    findingCount: 0,
                    primaryRootCause: 'project_context',
                }),
                reviewsEnabled: true,
                projectContextEnabled: true,
                projectAccess: {
                    provider: PullRequestProvider.GITHUB,
                    hasGitAppInstallation: true,
                },
                hasSemanticWritebackConfig: false,
                sourceThreadHasWritebackPr: false,
            }),
        ).toEqual({
            eligible: true,
            provider: PullRequestProvider.GITHUB,
            strategy: 'project_context',
            reason: null,
        });
    });

    it('allows memory project context writeback without a source finding', () => {
        expect(
            getAiAgentReviewItemWritebackEligibility({
                item: makeReviewItem({
                    source: 'memory',
                    latestFinding: null,
                    findingCount: 0,
                    primaryRootCause: 'project_context',
                    projectContextEntry: {
                        op: 'create',
                        id: null,
                        kind: 'definition',
                        content: 'Revenue means completed order revenue.',
                        terms: ['revenue'],
                        objects: [],
                    },
                    sourceMemory: {
                        uuid: 'memory-1',
                        slug: 'revenue-definition',
                    },
                }),
                reviewsEnabled: true,
                projectContextEnabled: true,
                projectAccess: {
                    provider: PullRequestProvider.GITHUB,
                    hasGitAppInstallation: true,
                },
                hasSemanticWritebackConfig: false,
                sourceThreadHasWritebackPr: false,
            }),
        ).toEqual({
            eligible: true,
            provider: PullRequestProvider.GITHUB,
            strategy: 'project_context',
            reason: null,
        });
    });

    it('blocks writeback when no agent is linked', () => {
        expect(
            getAiAgentReviewItemWritebackEligibility({
                item: makeReviewItem({ agentUuid: null }),
                reviewsEnabled: true,
                projectContextEnabled: false,
                projectAccess: {
                    provider: PullRequestProvider.GITHUB,
                    hasGitAppInstallation: true,
                },
                hasSemanticWritebackConfig: true,
                sourceThreadHasWritebackPr: false,
            }),
        ).toEqual({
            eligible: false,
            provider: null,
            strategy: 'semantic_layer',
            reason: 'missing_agent',
        });
    });

    it('blocks project context writeback for GitLab projects', () => {
        expect(
            getAiAgentReviewItemWritebackEligibility({
                item: makeReviewItem({
                    primaryRootCause: 'project_context',
                    latestFinding: {
                        uuid: 'finding-1',
                        promptUuid: 'prompt-1',
                        threadUuid: 'thread-1',
                        projectUuid: 'project-1',
                        agentUuid: 'agent-1',
                        subcategories: [],
                        fixTargets: ['project_context_rule'],
                        targetRefs: [],
                        evidenceExcerpts: [],
                        recommendation: null,
                        projectContextEntry: {
                            op: 'create',
                            id: null,
                            kind: 'context',
                            content: 'Use orders for revenue questions.',
                            terms: ['revenue'],
                            objects: [{ type: 'explore', name: 'orders' }],
                        },
                        skillProposal: null,
                        createdAt: NOW,
                    },
                }),
                reviewsEnabled: true,
                projectContextEnabled: true,
                projectAccess: {
                    provider: PullRequestProvider.GITLAB,
                    hasGitAppInstallation: true,
                },
                hasSemanticWritebackConfig: false,
                sourceThreadHasWritebackPr: false,
            }),
        ).toEqual({
            eligible: false,
            provider: PullRequestProvider.GITLAB,
            strategy: 'project_context',
            reason: 'unsupported_source_control',
        });
    });

    it('returns a reason when semantic writeback config is missing', () => {
        expect(
            getAiAgentReviewItemWritebackEligibility({
                item: makeReviewItem(),
                reviewsEnabled: true,
                projectContextEnabled: false,
                projectAccess: {
                    provider: PullRequestProvider.GITHUB,
                    hasGitAppInstallation: true,
                },
                hasSemanticWritebackConfig: false,
                sourceThreadHasWritebackPr: false,
            }),
        ).toEqual({
            eligible: false,
            provider: PullRequestProvider.GITHUB,
            strategy: 'semantic_layer',
            reason: 'missing_writeback_config',
        });
    });

    it('blocks writeback when an active remediation exists', () => {
        expect(
            getAiAgentReviewItemWritebackEligibility({
                item: makeReviewItem({
                    remediation: {
                        uuid: 'remediation-1',
                        fingerprint: 'fingerprint-1',
                        organizationUuid: 'org-1',
                        sourceFindingUuid: 'finding-1',
                        sourcePromptUuid: 'prompt-1',
                        sourceThreadUuid: 'thread-1',
                        sourceProjectUuid: 'project-1',
                        sourceAgentUuid: 'agent-1',
                        workThreadUuid: null,
                        pullRequestUuid: null,
                        linkedPrUrl: null,
                        previewProjectUuid: null,
                        previewAgentUuid: null,
                        previewThreadUuid: null,
                        status: 'pr_open',
                        errorMessage: null,
                        retryPrompt: 'Show revenue',
                        createdByUserUuid: null,
                        resolvedByUserUuid: null,
                        resolvedAt: null,
                        createdAt: NOW,
                        updatedAt: NOW,
                    },
                }),
                reviewsEnabled: true,
                projectContextEnabled: false,
                projectAccess: {
                    provider: PullRequestProvider.GITHUB,
                    hasGitAppInstallation: true,
                },
                hasSemanticWritebackConfig: true,
                sourceThreadHasWritebackPr: false,
            }),
        ).toEqual({
            eligible: false,
            provider: null,
            strategy: null,
            reason: 'writeback_in_progress',
        });
    });

    it('blocks writeback when the source thread already opened a PR', () => {
        expect(
            getAiAgentReviewItemWritebackEligibility({
                item: makeReviewItem(),
                reviewsEnabled: true,
                projectContextEnabled: false,
                projectAccess: {
                    provider: PullRequestProvider.GITHUB,
                    hasGitAppInstallation: true,
                },
                hasSemanticWritebackConfig: true,
                sourceThreadHasWritebackPr: true,
            }),
        ).toEqual({
            eligible: false,
            provider: null,
            strategy: null,
            reason: 'source_thread_writeback_exists',
        });
    });
});

describe('AiAgentAdminService.getReviewItemByPreviewThread', () => {
    it('classifies an unlinked thread as expected not found', async () => {
        const findReviewRemediationByPreviewThread = vi
            .fn()
            .mockResolvedValue(null);
        const service = makeService({
            aiAgentReviewClassifierModel: {
                findReviewRemediationByPreviewThread,
            },
        });

        await expect(
            service.getReviewItemByPreviewThread(
                makeAdminUser(),
                PREVIEW_THREAD_UUID,
            ),
        ).rejects.toThrow(ExpectedNotFoundError);
        expect(findReviewRemediationByPreviewThread).toHaveBeenCalledWith({
            organizationUuid: ORGANIZATION_UUID,
            previewThreadUuid: PREVIEW_THREAD_UUID,
        });
    });
});

describe('AiAgentAdminService.updateReviewItemStatus', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('resolves the linked remediation when the review item is resolved', async () => {
        const resolvedReviewItem = makeReviewItem({
            organizationUuid: ORGANIZATION_UUID,
            projectUuid: PROJECT_UUID,
            agentUuid: AGENT_UUID,
            status: 'resolved',
            remediation: makeRemediation({ status: 'pr_open' }),
        });
        const aiAgentReviewClassifierModel = {
            getPromotedFingerprintScope: vi.fn().mockResolvedValue({
                projectUuid: PROJECT_UUID,
                agentUuid: AGENT_UUID,
            }),
            getReviewItemScope: vi.fn().mockResolvedValue({
                projectUuid: PROJECT_UUID,
                agentUuid: AGENT_UUID,
            }),
            getReviewItem: vi
                .fn()
                .mockResolvedValueOnce(
                    makeReviewItem({
                        organizationUuid: ORGANIZATION_UUID,
                        projectUuid: PROJECT_UUID,
                        agentUuid: AGENT_UUID,
                        status: 'open',
                    }),
                )
                .mockResolvedValue(resolvedReviewItem),
            upsertReviewItemState: vi.fn().mockResolvedValue(undefined),
            updateReviewRemediationStatus: vi.fn().mockResolvedValue(undefined),
        };
        const service = makeService({ aiAgentReviewClassifierModel });

        await service.updateReviewItemStatus(makeAdminUser(), 'fingerprint-1', {
            status: 'resolved',
            dismissedReason: null,
        });

        expect(
            aiAgentReviewClassifierModel.updateReviewRemediationStatus,
        ).toHaveBeenCalledWith({
            remediationUuid: REMEDIATION_UUID,
            organizationUuid: ORGANIZATION_UUID,
            status: 'resolved',
            resolvedByUserUuid: USER_UUID,
        });
    });
});

describe('AiAgentAdminService.pollReviewRemediationPreview', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('creates a seeded preview work thread and links it to the remediation', async () => {
        const aiAgentModel = {
            createWebAppThreadWithPrompt: vi.fn().mockResolvedValue({
                threadUuid: PREVIEW_THREAD_UUID,
                promptUuid: 'prompt-uuid-1',
            }),
            updateThreadTitle: vi.fn().mockResolvedValue(undefined),
        };
        const schedulerClient = {
            aiAgentReviewRemediationRun: vi
                .fn()
                .mockResolvedValue({ jobId: 'job-1' }),
        };
        const aiAgentReviewClassifierModel = {
            getReviewRemediation: vi.fn().mockResolvedValue(makeRemediation()),
            getReviewItem: vi
                .fn()
                .mockResolvedValue(makeReviewItem({ title: 'Review revenue' })),
            setReviewRemediationPreviewThread: vi
                .fn()
                .mockResolvedValue(undefined),
            updateReviewRemediationStatus: vi.fn().mockResolvedValue(undefined),
        };
        const projectModel = {
            getPreviewAiAgentUuid: vi
                .fn()
                .mockResolvedValue(PREVIEW_AGENT_UUID),
        };
        const service = makeService({
            aiAgentModel,
            aiAgentReviewClassifierModel,
            projectModel,
            schedulerClient,
        });
        (getPullRequestComments as import('vitest').Mock).mockResolvedValue([
            `Preview ready: ${SITE_URL}/projects/${PREVIEW_PROJECT_UUID}/tables`,
        ]);

        await service.pollReviewRemediationPreview({
            organizationUuid: ORGANIZATION_UUID,
            projectUuid: PROJECT_UUID,
            userUuid: USER_UUID,
            fingerprint: 'fingerprint-1',
            remediationUuid: REMEDIATION_UUID,
            prUrl: 'https://github.com/acme/dbt/pull/42',
            startedAt: Date.now(),
        });

        expect(projectModel.getPreviewAiAgentUuid).toHaveBeenCalledWith({
            projectUuid: PROJECT_UUID,
            previewProjectUuid: PREVIEW_PROJECT_UUID,
            aiAgentUuid: AGENT_UUID,
        });
        expect(aiAgentModel.createWebAppThreadWithPrompt).toHaveBeenCalledWith({
            thread: {
                organizationUuid: ORGANIZATION_UUID,
                projectUuid: PREVIEW_PROJECT_UUID,
                userUuid: USER_UUID,
                createdFrom: 'web_app',
                agentUuid: PREVIEW_AGENT_UUID,
            },
            prompt: {
                createdByUserUuid: USER_UUID,
                prompt: expect.stringContaining(
                    "Re-run the user's original question",
                ),
                modelConfig: null,
                context: [
                    {
                        type: 'thread',
                        threadUuid: THREAD_UUID,
                        promptUuid: PROMPT_UUID,
                    },
                ],
            },
        });
        expect(aiAgentModel.updateThreadTitle).toHaveBeenCalledWith({
            threadUuid: PREVIEW_THREAD_UUID,
            title: 'Review fix: Review revenue',
        });
        expect(
            aiAgentReviewClassifierModel.setReviewRemediationPreviewThread,
        ).toHaveBeenCalledWith({
            remediationUuid: REMEDIATION_UUID,
            organizationUuid: ORGANIZATION_UUID,
            previewProjectUuid: PREVIEW_PROJECT_UUID,
            previewAgentUuid: PREVIEW_AGENT_UUID,
            previewThreadUuid: PREVIEW_THREAD_UUID,
        });
        expect(
            schedulerClient.aiAgentReviewRemediationRun,
        ).toHaveBeenCalledWith({
            organizationUuid: ORGANIZATION_UUID,
            projectUuid: PREVIEW_PROJECT_UUID,
            userUuid: USER_UUID,
            fingerprint: 'fingerprint-1',
            remediationUuid: REMEDIATION_UUID,
            agentUuid: PREVIEW_AGENT_UUID,
            threadUuid: PREVIEW_THREAD_UUID,
        });
    });

    it('falls back to the flagged prompt text when the verification prompt fails to seed', async () => {
        const aiAgentModel = {
            createWebAppThreadWithPrompt: vi
                .fn()
                .mockRejectedValueOnce(new Error('context insert failed'))
                .mockResolvedValue({
                    threadUuid: PREVIEW_THREAD_UUID,
                    promptUuid: 'prompt-uuid-1',
                }),
            updateThreadTitle: vi.fn().mockResolvedValue(undefined),
        };
        const schedulerClient = {
            aiAgentReviewRemediationRun: vi
                .fn()
                .mockResolvedValue({ jobId: 'job-1' }),
        };
        const service = makeService({ aiAgentModel, schedulerClient });
        (getPullRequestComments as import('vitest').Mock).mockResolvedValue([
            `Preview ready: ${SITE_URL}/projects/${PREVIEW_PROJECT_UUID}/tables`,
        ]);

        await service.pollReviewRemediationPreview({
            organizationUuid: ORGANIZATION_UUID,
            projectUuid: PROJECT_UUID,
            userUuid: USER_UUID,
            fingerprint: 'fingerprint-1',
            remediationUuid: REMEDIATION_UUID,
            prUrl: 'https://github.com/acme/dbt/pull/42',
            startedAt: Date.now(),
        });

        expect(
            aiAgentModel.createWebAppThreadWithPrompt,
        ).toHaveBeenLastCalledWith({
            thread: expect.objectContaining({
                projectUuid: PREVIEW_PROJECT_UUID,
            }),
            prompt: {
                createdByUserUuid: USER_UUID,
                prompt: 'Show revenue',
                modelConfig: null,
            },
        });
        expect(schedulerClient.aiAgentReviewRemediationRun).toHaveBeenCalled();
    });

    it('links no preview thread when seeding fails and there is no retry prompt', async () => {
        const aiAgentModel = {
            createWebAppThreadWithPrompt: vi
                .fn()
                .mockRejectedValue(new Error('context insert failed')),
            updateThreadTitle: vi.fn().mockResolvedValue(undefined),
        };
        const schedulerClient = {
            aiAgentReviewRemediationRun: vi
                .fn()
                .mockResolvedValue({ jobId: 'job-1' }),
        };
        const aiAgentReviewClassifierModel = {
            getReviewRemediation: vi
                .fn()
                .mockResolvedValue(makeRemediation({ retryPrompt: null })),
            getReviewItem: vi
                .fn()
                .mockResolvedValue(makeReviewItem({ title: 'Review revenue' })),
            setReviewRemediationPreviewThread: vi
                .fn()
                .mockResolvedValue(undefined),
            updateReviewRemediationStatus: vi.fn().mockResolvedValue(undefined),
        };
        const service = makeService({
            aiAgentModel,
            aiAgentReviewClassifierModel,
            schedulerClient,
        });
        (getPullRequestComments as import('vitest').Mock).mockResolvedValue([
            `Preview ready: ${SITE_URL}/projects/${PREVIEW_PROJECT_UUID}/tables`,
        ]);

        await service.pollReviewRemediationPreview({
            organizationUuid: ORGANIZATION_UUID,
            projectUuid: PROJECT_UUID,
            userUuid: USER_UUID,
            fingerprint: 'fingerprint-1',
            remediationUuid: REMEDIATION_UUID,
            prUrl: 'https://github.com/acme/dbt/pull/42',
            startedAt: Date.now(),
        });

        expect(
            aiAgentReviewClassifierModel.setReviewRemediationPreviewThread,
        ).not.toHaveBeenCalled();
        expect(aiAgentModel.createWebAppThreadWithPrompt).toHaveBeenCalledTimes(
            1,
        );
        expect(
            schedulerClient.aiAgentReviewRemediationRun,
        ).not.toHaveBeenCalled();
    });

    it('marks remediation failed when no preview URL is published in time', async () => {
        const aiAgentReviewClassifierModel = {
            updateReviewRemediationStatus: vi.fn().mockResolvedValue(undefined),
        };
        const schedulerClient = {
            aiAgentReviewRemediationPreview: vi
                .fn()
                .mockResolvedValue(undefined),
        };
        const service = makeService({
            aiAgentReviewClassifierModel,
            schedulerClient,
        });

        await service.pollReviewRemediationPreview({
            organizationUuid: ORGANIZATION_UUID,
            projectUuid: PROJECT_UUID,
            userUuid: USER_UUID,
            fingerprint: 'fingerprint-1',
            remediationUuid: REMEDIATION_UUID,
            prUrl: 'https://github.com/acme/dbt/pull/42',
            startedAt: Date.now() - 11 * 60_000,
        });

        expect(
            aiAgentReviewClassifierModel.updateReviewRemediationStatus,
        ).toHaveBeenCalledWith({
            remediationUuid: REMEDIATION_UUID,
            organizationUuid: ORGANIZATION_UUID,
            status: 'failed',
            errorMessage: 'Preview URL was not published in time',
        });
        expect(
            schedulerClient.aiAgentReviewRemediationPreview,
        ).not.toHaveBeenCalled();
    });

    it('instructs the verification agent to stay on governed explores', async () => {
        const aiAgentModel = {
            createWebAppThreadWithPrompt: vi.fn().mockResolvedValue({
                threadUuid: PREVIEW_THREAD_UUID,
                promptUuid: 'prompt-uuid-1',
            }),
            updateThreadTitle: vi.fn().mockResolvedValue(undefined),
        };
        const service = makeService({ aiAgentModel });
        (getPullRequestComments as import('vitest').Mock).mockResolvedValue([
            `Preview ready: ${SITE_URL}/projects/${PREVIEW_PROJECT_UUID}/tables`,
        ]);

        await service.pollReviewRemediationPreview({
            organizationUuid: ORGANIZATION_UUID,
            projectUuid: PROJECT_UUID,
            userUuid: USER_UUID,
            fingerprint: 'fingerprint-1',
            remediationUuid: REMEDIATION_UUID,
            prUrl: PR_URL,
            startedAt: Date.now(),
        });

        expect(aiAgentModel.createWebAppThreadWithPrompt).toHaveBeenCalledWith(
            expect.objectContaining({
                prompt: expect.objectContaining({
                    prompt: expect.stringContaining(
                        'do not fall back to raw SQL',
                    ),
                }),
            }),
        );
    });
});

describe('AiAgentAdminService.getReviewItemActivity', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    const makeEvent = (eventType: string, payload = {}) => ({
        uuid: `event-${eventType}`,
        remediationUuid: REMEDIATION_UUID,
        eventType,
        occurredAt: NOW,
        payload,
        createdByUserUuid: null,
    });

    it('returns a writeback live state with the live progress message', async () => {
        const aiAgentReviewClassifierModel = {
            getReviewItem: vi.fn().mockResolvedValue(
                makeReviewItem({
                    prWritebackMessage: 'Reading payments.yml',
                    remediation: makeRemediation({ status: 'running' }),
                }),
            ),
            listRemediationEvents: vi
                .fn()
                .mockResolvedValue([makeEvent('finding_opened')]),
        };
        const service = makeService({ aiAgentReviewClassifierModel });

        const activity = await service.getReviewItemActivity(
            makeAdminUser(),
            'fingerprint-1',
        );

        expect(activity.liveState).toBe('writeback');
        expect(activity.liveMessage).toBe('Reading payments.yml');
    });

    it('returns events with a compiling live state before the preview compiles', async () => {
        const aiAgentReviewClassifierModel = {
            getReviewItem: vi.fn().mockResolvedValue(
                makeReviewItem({
                    remediation: makeRemediation({ status: 'pr_open' }),
                }),
            ),
            listRemediationEvents: vi
                .fn()
                .mockResolvedValue([
                    makeEvent('finding_opened'),
                    makeEvent('pr_opened'),
                ]),
        };
        const service = makeService({ aiAgentReviewClassifierModel });

        const activity = await service.getReviewItemActivity(
            makeAdminUser(),
            'fingerprint-1',
        );

        expect(activity.events).toHaveLength(2);
        expect(activity.liveState).toBe('compiling');
    });

    it('returns a verifying live state after the preview compiles', async () => {
        const aiAgentReviewClassifierModel = {
            getReviewItem: vi.fn().mockResolvedValue(
                makeReviewItem({
                    remediation: makeRemediation({ status: 'preview_ready' }),
                }),
            ),
            listRemediationEvents: vi
                .fn()
                .mockResolvedValue([
                    makeEvent('finding_opened'),
                    makeEvent('pr_opened'),
                    makeEvent('preview_compiled'),
                ]),
        };
        const service = makeService({ aiAgentReviewClassifierModel });

        const activity = await service.getReviewItemActivity(
            makeAdminUser(),
            'fingerprint-1',
        );

        expect(activity.liveState).toBe('verifying');
    });

    it('returns no live state once verification completed or remediation is terminal', async () => {
        const aiAgentReviewClassifierModel = {
            getReviewItem: vi.fn().mockResolvedValue(
                makeReviewItem({
                    remediation: makeRemediation({ status: 'resolved' }),
                }),
            ),
            listRemediationEvents: vi
                .fn()
                .mockResolvedValue([
                    makeEvent('pr_opened'),
                    makeEvent('preview_compiled'),
                    makeEvent('verification_completed'),
                    makeEvent('resolved'),
                ]),
        };
        const service = makeService({ aiAgentReviewClassifierModel });

        const activity = await service.getReviewItemActivity(
            makeAdminUser(),
            'fingerprint-1',
        );

        expect(activity.liveState).toBeNull();
    });

    it('returns an empty feed when the item has no remediation', async () => {
        const aiAgentReviewClassifierModel = {
            getReviewItem: vi
                .fn()
                .mockResolvedValue(makeReviewItem({ remediation: null })),
            listRemediationEvents: vi.fn(),
            listReviewItemEvents: vi.fn().mockResolvedValue([]),
        };
        const service = makeService({ aiAgentReviewClassifierModel });

        const activity = await service.getReviewItemActivity(
            makeAdminUser(),
            'fingerprint-1',
        );

        expect(activity).toEqual({
            events: [],
            liveState: null,
            liveMessage: null,
            verdictStale: false,
        });
        expect(
            aiAgentReviewClassifierModel.listReviewItemEvents,
        ).toHaveBeenCalledWith({
            organizationUuid: ORGANIZATION_UUID,
            fingerprint: 'fingerprint-1',
        });
    });
});

describe('AiAgentAdminService project-scoped read access', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    const projectModel = {
        getAllByOrganizationUuid: vi.fn().mockResolvedValue([
            { projectUuid: PROJECT_UUID, type: ProjectType.DEFAULT },
            { projectUuid: OTHER_PROJECT_UUID, type: ProjectType.DEFAULT },
        ]),
    };

    it('lets a project-scoped user read an item in a project they can access', async () => {
        const aiAgentReviewClassifierModel = {
            getReviewItem: vi
                .fn()
                .mockResolvedValue(
                    makeReviewItem({ projectUuid: PROJECT_UUID }),
                ),
            listRemediationEvents: vi.fn().mockResolvedValue([]),
        };
        const service = makeService({
            aiAgentReviewClassifierModel,
            projectModel,
        });

        // No remediation → empty feed, but the per-item project check passes.
        const activity = await service.getReviewItemActivity(
            makeProjectUser(),
            'fingerprint-1',
        );
        expect(activity.events).toEqual([]);
    });

    it('forbids a project-scoped user from an item in another project', async () => {
        const aiAgentReviewClassifierModel = {
            getReviewItem: vi
                .fn()
                .mockResolvedValue(
                    makeReviewItem({ projectUuid: OTHER_PROJECT_UUID }),
                ),
        };
        const service = makeService({
            aiAgentReviewClassifierModel,
            projectModel,
        });

        await expect(
            service.getReviewItemActivity(makeProjectUser(), 'fingerprint-1'),
        ).rejects.toThrow(
            'Insufficient permissions to access this AI agent resource',
        );
    });

    it('forbids a user with no AI access at all', async () => {
        const service = makeService({ projectModel });
        const user = {
            ...makeAdminUser(),
            ability: new Ability<PossibleAbilities>([]),
        };

        await expect(
            service.getReviewItemActivity(user, 'fingerprint-1'),
        ).rejects.toThrow(
            'Insufficient permissions to access AI agent features',
        );
    });

    it('forbids an org view-only principal (no widening to interactive_viewer)', async () => {
        // Holds org-wide view:AiAgent + view:OrganizationAiAgent but no manage.
        // resolveReadScope gates on manage, so this principal must be denied
        // rather than handed {kind:'all'} cross-project admin reads.
        const service = makeService({ projectModel });

        await expect(
            service.getReviewItemActivity(makeOrgViewerUser(), 'fingerprint-1'),
        ).rejects.toThrow(
            'Insufficient permissions to access AI agent features',
        );
        await expect(
            service.getAllThreads(makeOrgViewerUser()),
        ).rejects.toThrow(
            'Insufficient permissions to access AI agent features',
        );
    });

    it('forbids reading a linked pull request diff without view:SourceCode', async () => {
        const aiAgentReviewClassifierModel = {
            getReviewItem: vi.fn().mockResolvedValue(
                makeReviewItem({
                    organizationUuid: ORGANIZATION_UUID,
                    projectUuid: PROJECT_UUID,
                    linkedPrUrl: PR_URL,
                }),
            ),
        };
        const service = makeService({
            aiAgentReviewClassifierModel,
            projectModel,
        });
        (getPullRequestDiffFiles as import('vitest').Mock).mockResolvedValue({
            files: [],
            additions: 0,
            deletions: 0,
        });

        await expect(
            service.getReviewItemPrDiff(
                makeAiAdminWithoutSourceCodeUser(),
                'fingerprint-1',
            ),
        ).rejects.toThrow(ForbiddenError);
        expect(getPullRequestDiffFiles).not.toHaveBeenCalled();
    });

    it('reads a linked pull request diff with view:SourceCode', async () => {
        const aiAgentReviewClassifierModel = {
            getReviewItem: vi.fn().mockResolvedValue(
                makeReviewItem({
                    organizationUuid: ORGANIZATION_UUID,
                    projectUuid: PROJECT_UUID,
                    linkedPrUrl: PR_URL,
                }),
            ),
        };
        const service = makeService({
            aiAgentReviewClassifierModel,
            projectModel,
        });
        (getPullRequestDiffFiles as import('vitest').Mock).mockResolvedValue({
            files: [],
            additions: 0,
            deletions: 0,
        });

        await expect(
            service.getReviewItemPrDiff(makeAdminUser(), 'fingerprint-1'),
        ).resolves.toEqual({
            prUrl: PR_URL,
            files: [],
            additions: 0,
            deletions: 0,
        });
        expect(getPullRequestDiffFiles).toHaveBeenCalledTimes(1);
    });
});

describe('AiAgentAdminService.runReviewItemWritebackJob', () => {
    const payload = {
        fingerprint: 'fingerprint-1',
        organizationUuid: ORGANIZATION_UUID,
        projectUuid: PROJECT_UUID,
        userUuid: USER_UUID,
        remediationUuid: REMEDIATION_UUID,
    };

    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('loads the person for the payload organisation', async () => {
        const findSessionUserAndOrgByUuid = vi
            .fn()
            .mockResolvedValue(makeAdminUser());
        const findSessionUserByUUID = vi
            .fn()
            .mockResolvedValue(makeAdminUser());
        const service = makeService({
            userModel: { findSessionUserAndOrgByUuid, findSessionUserByUUID },
        });

        await service.runReviewItemWritebackJob(payload);

        expect(findSessionUserAndOrgByUuid).toHaveBeenCalledExactlyOnceWith(
            USER_UUID,
            ORGANIZATION_UUID,
        );
        expect(findSessionUserByUUID).not.toHaveBeenCalled();
    });

    it('uses the job membership when the person has an older organisation', async () => {
        const jobUser = makeAdminUser();
        const olderUser = {
            ...jobUser,
            organizationUuid: 'older-organisation',
        };
        const findSessionUserByUUID = vi.fn().mockResolvedValue(olderUser);
        const findSessionUserAndOrgByUuid = vi
            .fn()
            .mockImplementation(
                async (userUuid: string, organizationUuid: string) => {
                    expect(userUuid).toBe(USER_UUID);
                    return organizationUuid === ORGANIZATION_UUID
                        ? jobUser
                        : olderUser;
                },
            );
        const generateAgentThreadResponse = vi
            .fn()
            .mockResolvedValue('Opened a pull request.');
        const service = makeService({
            userModel: { findSessionUserByUUID, findSessionUserAndOrgByUuid },
            aiAgentService: { generateAgentThreadResponse },
        });

        await service.runReviewItemWritebackJob(payload);

        expect(generateAgentThreadResponse).toHaveBeenCalledWith(
            jobUser,
            expect.anything(),
        );
        expect(findSessionUserByUUID).not.toHaveBeenCalled();
    });

    it.each(['removed membership', 'missing person'])(
        'fails through the existing path for a %s with InvalidUser',
        async () => {
            const error = new InvalidUser(
                `Cannot find user with uuid ${USER_UUID} and org ${ORGANIZATION_UUID}`,
            );
            const updateReviewRemediationStatus = vi.fn();
            const setReviewItemWritebackStatus = vi.fn();
            const generateAgentThreadResponse = vi.fn();
            const service = makeService({
                userModel: {
                    findSessionUserAndOrgByUuid: vi
                        .fn()
                        .mockRejectedValue(error),
                },
                aiAgentReviewClassifierModel: {
                    updateReviewRemediationStatus,
                    setReviewItemWritebackStatus,
                },
                aiAgentService: { generateAgentThreadResponse },
            });

            await expect(
                service.runReviewItemWritebackJob(payload),
            ).rejects.toBe(error);
            expect(error).toBeInstanceOf(InvalidUser);
            expect(error).not.toBeInstanceOf(NotFoundError);
            expect(updateReviewRemediationStatus).toHaveBeenLastCalledWith({
                remediationUuid: REMEDIATION_UUID,
                organizationUuid: ORGANIZATION_UUID,
                status: 'failed',
                errorMessage: error.message,
            });
            expect(setReviewItemWritebackStatus).toHaveBeenLastCalledWith({
                fingerprint: payload.fingerprint,
                organizationUuid: ORGANIZATION_UUID,
                projectUuid: PROJECT_UUID,
                agentUuid: AGENT_UUID,
                status: 'failed',
                message: error.message,
            });
            expect(generateAgentThreadResponse).not.toHaveBeenCalled();
        },
    );

    it('enqueues a compile poll instead of seeding the verification thread inline', async () => {
        const aiAgentModel = {
            createWebAppThreadWithPrompt: vi.fn(),
            updateThreadTitle: vi.fn(),
        };
        const schedulerClient = {
            aiAgentReviewRemediationCompile: vi
                .fn()
                .mockResolvedValue({ jobId: 'job-1' }),
            aiAgentReviewRemediationRun: vi
                .fn()
                .mockResolvedValue({ jobId: 'job-2' }),
        };
        const service = makeService({ aiAgentModel, schedulerClient });

        await service.runReviewItemWritebackJob(payload);

        expect(
            schedulerClient.aiAgentReviewRemediationCompile,
        ).toHaveBeenCalledWith(
            expect.objectContaining({
                organizationUuid: ORGANIZATION_UUID,
                projectUuid: PROJECT_UUID,
                userUuid: USER_UUID,
                fingerprint: 'fingerprint-1',
                remediationUuid: REMEDIATION_UUID,
                previewProjectUuid: PREVIEW_PROJECT_UUID,
                compileJobUuid: COMPILE_JOB_UUID,
                startedAt: expect.any(Number),
            }),
        );
        expect(
            aiAgentModel.createWebAppThreadWithPrompt,
        ).not.toHaveBeenCalled();
        expect(
            schedulerClient.aiAgentReviewRemediationRun,
        ).not.toHaveBeenCalled();
    });

    it('runs the build-fix thread and records a pr_opened activity event', async () => {
        const aiAgentReviewClassifierModel = {
            createRemediationEvent: vi.fn().mockResolvedValue(undefined),
        };
        const aiAgentService = {
            generateAgentThreadResponse: vi
                .fn()
                .mockResolvedValue('Opened a pull request.'),
        };
        const service = makeService({
            aiAgentReviewClassifierModel,
            aiAgentService,
        });

        await service.runReviewItemWritebackJob(payload);

        // The build-fix thread (not the headless sandbox) opens the PR, pinning
        // the editDbtProject tool on the opening turn.
        expect(aiAgentService.generateAgentThreadResponse).toHaveBeenCalledWith(
            expect.anything(),
            expect.objectContaining({
                threadUuid: WORK_THREAD_UUID,
                autoApproveSql: true,
                toolHints: ['editDbtProject'],
                forceToolHints: true,
                suppressWritebackPreview: true,
            }),
        );
        // writeback_completed is emitted by the shared editDbtProject seam, not
        // the job; the job records pr_opened once it resolves the opened PR.
        expect(
            aiAgentReviewClassifierModel.createRemediationEvent,
        ).toHaveBeenCalledWith(
            expect.objectContaining({
                event: {
                    eventType: 'pr_opened',
                    payload: { prUrl: PR_URL, prNumber: 42 },
                },
            }),
        );
    });

    it('treats a stored editDbtProject result without structuredContent as terminal', async () => {
        // Rows in ai_agent_tool_results keep only the text and the metadata,
        // so the persisted envelope has no structuredContent.
        const getToolResultsForPrompt = vi.fn().mockResolvedValue([
            {
                toolType: 'built-in' as const,
                toolName: 'editDbtProject',
                result: 'Opened a pull request.',
                metadata: { status: 'success', prUrl: PR_URL },
            },
        ]);
        const generateAgentThreadResponse = vi.fn();
        const createRemediationEvent = vi.fn().mockResolvedValue(undefined);
        const setReviewItemWritebackStatus = vi
            .fn()
            .mockResolvedValue(undefined);
        const service = makeService({
            aiAgentModel: { getToolResultsForPrompt },
            aiAgentService: { generateAgentThreadResponse },
            aiAgentReviewClassifierModel: {
                createRemediationEvent,
                setReviewItemWritebackStatus,
            },
        });

        await expect(
            service.runReviewItemWritebackJob(payload),
        ).resolves.toBeUndefined();

        expect(generateAgentThreadResponse).not.toHaveBeenCalled();
        expect(createRemediationEvent).toHaveBeenCalledWith(
            expect.objectContaining({
                event: {
                    eventType: 'pr_opened',
                    payload: { prUrl: PR_URL, prNumber: 42 },
                },
            }),
        );
        expect(setReviewItemWritebackStatus).toHaveBeenLastCalledWith(
            expect.objectContaining({ status: 'completed' }),
        );
    });

    it('continues the build-fix thread when the dbt source is unresolved', async () => {
        const generateAgentThreadResponse = vi
            .fn()
            .mockResolvedValue('Opened a pull request.');
        const setReviewItemWritebackStatus = vi
            .fn()
            .mockResolvedValue(undefined);
        const service = makeService({
            aiAgentReviewClassifierModel: {
                getReviewItem: vi.fn().mockResolvedValue(
                    makeReviewItem({
                        latestFinding: makeLatestFinding(),
                    }),
                ),
                setReviewItemWritebackStatus,
            },
            projectModel: {
                findExploreTableSummariesFromCache: vi.fn().mockResolvedValue({
                    orders: {
                        name: 'orders',
                        baseTable: 'orders',
                        tables: {
                            orders: {
                                name: 'orders',
                                ymlPath: 'models/orders.yml',
                            },
                        },
                    },
                }),
            },
            aiAgentService: { generateAgentThreadResponse },
        });

        await expect(
            service.runReviewItemWritebackJob(payload),
        ).resolves.toBeUndefined();
        expect(generateAgentThreadResponse).toHaveBeenCalledWith(
            expect.anything(),
            expect.objectContaining({ dbtSourceUuid: undefined }),
        );
        expect(setReviewItemWritebackStatus).toHaveBeenLastCalledWith(
            expect.objectContaining({ status: 'completed' }),
        );
    });

    it.each([
        {
            resolution: 'ambiguous',
            sourceUuids: [
                '00000000-0000-0000-0000-000000000013',
                '00000000-0000-0000-0000-000000000014',
            ],
            expectedMessage:
                'This finding spans more than one dbt source. A single writeback cannot safely target several repositories at once.',
        },
    ])(
        'fails an $resolution source before starting the build-fix thread',
        async ({ sourceUuids, expectedMessage }) => {
            const modelNames = sourceUuids.map((_, index) => `model_${index}`);
            const generateAgentThreadResponse = vi.fn();
            const updateReviewRemediationStatus = vi
                .fn()
                .mockResolvedValue(undefined);
            const setReviewItemWritebackStatus = vi
                .fn()
                .mockResolvedValue(undefined);
            const service = makeService({
                aiAgentReviewClassifierModel: {
                    getReviewItem: vi.fn().mockResolvedValue(
                        makeReviewItem({
                            latestFinding: makeLatestFinding(
                                modelNames.map((modelName) => ({
                                    type: 'model',
                                    modelName,
                                })),
                            ),
                        }),
                    ),
                    updateReviewRemediationStatus,
                    setReviewItemWritebackStatus,
                },
                projectModel: {
                    findExploreTableSummariesFromCache: vi
                        .fn()
                        .mockResolvedValue(
                            Object.fromEntries(
                                sourceUuids.map((dbtSourceUuid, index) => {
                                    const modelName = modelNames[index];
                                    return [
                                        modelName,
                                        {
                                            name: modelName,
                                            baseTable: modelName,
                                            tables: {
                                                [modelName]: {
                                                    name: modelName,
                                                    ymlPath: `models/${modelName}.yml`,
                                                    dbtSourceUuid,
                                                },
                                            },
                                        },
                                    ];
                                }),
                            ),
                        ),
                },
                aiAgentService: { generateAgentThreadResponse },
            });

            await expect(
                service.runReviewItemWritebackJob(payload),
            ).rejects.toThrow(expectedMessage);
            expect(generateAgentThreadResponse).not.toHaveBeenCalled();
            expect(updateReviewRemediationStatus).toHaveBeenLastCalledWith(
                expect.objectContaining({
                    remediationUuid: REMEDIATION_UUID,
                    status: 'failed',
                    errorMessage: expectedMessage,
                }),
            );
            expect(setReviewItemWritebackStatus).toHaveBeenLastCalledWith(
                expect.objectContaining({
                    status: 'failed',
                    message: expectedMessage,
                }),
            );
        },
    );

    it('waits for a pending dbt writeback to finish and uses its pull request', async () => {
        const setReviewItemPrLink = vi.fn().mockResolvedValue(undefined);
        const aiAgentReviewWriteback = vi.fn().mockResolvedValue({
            jobId: 'continuation-job-1',
        });
        const service = makeService({
            aiAgentModel: {
                getToolResultsForPrompt: vi
                    .fn()
                    .mockResolvedValueOnce([])
                    .mockResolvedValueOnce([
                        {
                            toolType: 'built-in' as const,
                            toolName: 'editDbtProject',
                            result: 'Writeback is running.',
                            metadata: {
                                status: 'pending',
                                aiWritebackRunUuid: 'writeback-run-1',
                            },
                        },
                    ])
                    .mockResolvedValue([
                        {
                            toolType: 'built-in' as const,
                            toolName: 'editDbtProject',
                            result: 'Opened a pull request.',
                            metadata: {
                                status: 'success',
                                prUrl: PR_URL,
                            },
                        },
                    ]),
            },
            aiAgentReviewClassifierModel: {
                setReviewItemPrLink,
                getThreadWritebackPullRequests: vi
                    .fn()
                    .mockResolvedValue(new Map([[WORK_THREAD_UUID, []]])),
            },
            schedulerClient: { aiAgentReviewWriteback },
        });

        await expect(
            service.runReviewItemWritebackJob(payload),
        ).resolves.toBeUndefined();
        expect(setReviewItemPrLink).not.toHaveBeenCalled();
        expect(aiAgentReviewWriteback).toHaveBeenCalledWith(
            payload,
            expect.any(Date),
            true,
        );

        await expect(
            service.runReviewItemWritebackJob(payload),
        ).resolves.toBeUndefined();
        expect(setReviewItemPrLink).toHaveBeenCalledWith(
            expect.objectContaining({ linkedPrUrl: PR_URL, prState: 'open' }),
        );
    });

    it('fails actionably when a pending dbt writeback exceeds its deadline', async () => {
        const aiAgentReviewWriteback = vi.fn();
        const service = makeService({
            aiAgentModel: {
                getThreadMessages: vi.fn().mockResolvedValue([
                    {
                        ai_prompt_uuid: 'prompt-uuid-1',
                        created_at: new Date(Date.now() - 61 * 60 * 1000),
                    },
                ]),
                getToolResultsForPrompt: vi.fn().mockResolvedValue([
                    {
                        toolType: 'built-in' as const,
                        toolName: 'editDbtProject',
                        result: 'Writeback is running.',
                        metadata: {
                            status: 'pending',
                            aiWritebackRunUuid: 'writeback-run-1',
                        },
                    },
                ]),
            },
            schedulerClient: { aiAgentReviewWriteback },
        });

        await expect(
            service.runReviewItemWritebackJob(payload),
        ).rejects.toThrow(
            'Writeback did not finish within 60 minutes. Try again.',
        );
        expect(aiAgentReviewWriteback).not.toHaveBeenCalled();
    });

    it('keeps remediation open when dbt source selection prevents a pull request', async () => {
        const updateReviewRemediationStatus = vi
            .fn()
            .mockResolvedValue(undefined);
        const setReviewItemWritebackStatus = vi
            .fn()
            .mockResolvedValue(undefined);
        const service = makeService({
            aiAgentModel: {
                getToolResultsForPrompt: vi.fn().mockResolvedValue([
                    {
                        toolType: 'built-in' as const,
                        toolName: 'editDbtProject',
                        result: 'Select a dbt source and try again.',
                        metadata: {
                            status: 'success',
                            prUrl: null,
                            needsDbtSourceSelection: true,
                            dbtSourceOptions: [
                                {
                                    projectDbtSourceUuid: 'source-1',
                                    name: 'primary',
                                    isPrimary: true,
                                    repository: 'acme/analytics',
                                    branch: 'main',
                                    projectSubPath: '.',
                                },
                            ],
                        },
                    },
                ]),
            },
            aiAgentReviewClassifierModel: {
                updateReviewRemediationStatus,
                setReviewItemWritebackStatus,
                getThreadWritebackPullRequests: vi
                    .fn()
                    .mockResolvedValue(new Map([[WORK_THREAD_UUID, []]])),
            },
            aiAgentService: {
                generateAgentThreadResponse: vi
                    .fn()
                    .mockResolvedValue('I need a source selection.'),
            },
        });

        await expect(
            service.runReviewItemWritebackJob(payload),
        ).rejects.toThrow('Select a dbt source and try again');
        expect(updateReviewRemediationStatus).toHaveBeenLastCalledWith(
            expect.objectContaining({
                remediationUuid: REMEDIATION_UUID,
                status: 'failed',
                errorMessage: expect.stringContaining(
                    'Select a dbt source and try again',
                ),
            }),
        );
        expect(setReviewItemWritebackStatus).toHaveBeenLastCalledWith(
            expect.objectContaining({ status: 'failed' }),
        );
        expect(updateReviewRemediationStatus).not.toHaveBeenCalledWith(
            expect.objectContaining({ status: 'resolved' }),
        );
    });

    it('resolves remediation when writeback confirms no changes are needed', async () => {
        const updateReviewRemediationStatus = vi
            .fn()
            .mockResolvedValue(undefined);
        const setReviewItemWritebackStatus = vi
            .fn()
            .mockResolvedValue(undefined);
        const service = makeService({
            aiAgentModel: {
                getToolResultsForPrompt: vi.fn().mockResolvedValue([
                    {
                        toolType: 'built-in' as const,
                        toolName: 'editDbtProject',
                        result: 'No file changes were needed.',
                        metadata: {
                            status: 'success',
                            prUrl: null,
                            needsDbtSourceSelection: false,
                        },
                    },
                ]),
            },
            aiAgentReviewClassifierModel: {
                updateReviewRemediationStatus,
                setReviewItemWritebackStatus,
                getThreadWritebackPullRequests: vi
                    .fn()
                    .mockResolvedValue(new Map([[WORK_THREAD_UUID, []]])),
            },
            aiAgentService: {
                generateAgentThreadResponse: vi
                    .fn()
                    .mockResolvedValue(
                        'The existing semantic layer already contains the requested hint. No changes are needed.',
                    ),
            },
        });

        await expect(
            service.runReviewItemWritebackJob(payload),
        ).resolves.toBeUndefined();
        expect(updateReviewRemediationStatus).toHaveBeenLastCalledWith(
            expect.objectContaining({
                remediationUuid: REMEDIATION_UUID,
                status: 'resolved',
            }),
        );
        expect(setReviewItemWritebackStatus).toHaveBeenLastCalledWith(
            expect.objectContaining({
                status: 'completed',
                message: 'Writeback ran — no changes were needed',
            }),
        );
    });

    it('re-verifies a remediation in place on retest', async () => {
        const schedulerClient = {
            aiAgentReviewRemediationCompile: vi
                .fn()
                .mockResolvedValue({ jobId: 'job-1' }),
        };
        const projectService = {
            scheduleCompileProject: vi
                .fn()
                .mockResolvedValue({ jobUuid: COMPILE_JOB_UUID }),
        };
        const aiAgentReviewClassifierModel = {
            getReviewItem: vi.fn().mockResolvedValue(
                makeReviewItem({
                    remediation: makeRemediation({
                        previewProjectUuid: PREVIEW_PROJECT_UUID,
                        previewThreadUuid: PREVIEW_THREAD_UUID,
                    }),
                }),
            ),
            updateReviewRemediationStatus: vi.fn().mockResolvedValue(undefined),
        };
        const service = makeService({
            schedulerClient,
            projectService,
            aiAgentReviewClassifierModel,
        });

        await service.retestReviewRemediation(makeAdminUser(), 'fingerprint-1');

        // Recompiles the existing preview in place (no new clone) ...
        expect(projectService.scheduleCompileProject).toHaveBeenCalledWith(
            expect.anything(),
            PREVIEW_PROJECT_UUID,
            expect.anything(),
            true,
            true,
        );
        // ... then reuses the compile poll to re-run verification.
        expect(
            schedulerClient.aiAgentReviewRemediationCompile,
        ).toHaveBeenCalledWith(
            expect.objectContaining({
                remediationUuid: REMEDIATION_UUID,
                previewProjectUuid: PREVIEW_PROJECT_UUID,
                compileJobUuid: COMPILE_JOB_UUID,
            }),
        );
    });
});

describe('AiAgentAdminService.pollReviewRemediationCompile', () => {
    const payload = {
        organizationUuid: ORGANIZATION_UUID,
        projectUuid: PROJECT_UUID,
        userUuid: USER_UUID,
        fingerprint: 'fingerprint-1',
        remediationUuid: REMEDIATION_UUID,
        previewProjectUuid: PREVIEW_PROJECT_UUID,
        compileJobUuid: COMPILE_JOB_UUID,
        startedAt: Date.now(),
    };

    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('seeds the verification thread once the compile job is done', async () => {
        const jobModel = {
            get: vi.fn().mockResolvedValue({ jobStatus: JobStatusType.DONE }),
        };
        const aiAgentModel = {
            createWebAppThreadWithPrompt: vi.fn().mockResolvedValue({
                threadUuid: PREVIEW_THREAD_UUID,
                promptUuid: 'prompt-uuid-1',
            }),
            updateThreadTitle: vi.fn().mockResolvedValue(undefined),
        };
        const schedulerClient = {
            aiAgentReviewRemediationCompile: vi.fn(),
            aiAgentReviewRemediationRun: vi
                .fn()
                .mockResolvedValue({ jobId: 'job-1' }),
        };
        const aiAgentReviewClassifierModel = {
            setReviewRemediationPreviewThread: vi
                .fn()
                .mockResolvedValue(undefined),
        };
        const service = makeService({
            jobModel,
            aiAgentModel,
            schedulerClient,
            aiAgentReviewClassifierModel,
        });

        await service.pollReviewRemediationCompile(payload);

        expect(jobModel.get).toHaveBeenCalledWith(COMPILE_JOB_UUID);
        expect(aiAgentModel.createWebAppThreadWithPrompt).toHaveBeenCalledWith(
            expect.objectContaining({
                thread: expect.objectContaining({
                    projectUuid: PREVIEW_PROJECT_UUID,
                }),
            }),
        );
        expect(
            aiAgentReviewClassifierModel.setReviewRemediationPreviewThread,
        ).toHaveBeenCalled();
        expect(schedulerClient.aiAgentReviewRemediationRun).toHaveBeenCalled();
        expect(
            schedulerClient.aiAgentReviewRemediationCompile,
        ).not.toHaveBeenCalled();
    });

    it('records a preview_compiled activity event when the compile lands', async () => {
        const jobModel = {
            get: vi.fn().mockResolvedValue({ jobStatus: JobStatusType.DONE }),
        };
        const aiAgentReviewClassifierModel = {
            createRemediationEvent: vi.fn().mockResolvedValue(undefined),
        };
        const service = makeService({
            jobModel,
            aiAgentReviewClassifierModel,
        });

        await service.pollReviewRemediationCompile(payload);

        expect(
            aiAgentReviewClassifierModel.createRemediationEvent,
        ).toHaveBeenCalledWith({
            remediationUuid: REMEDIATION_UUID,
            organizationUuid: ORGANIZATION_UUID,
            event: {
                eventType: 'preview_compiled',
                payload: { previewProjectUuid: PREVIEW_PROJECT_UUID },
            },
        });
    });

    it('re-enqueues itself while the compile job is still running', async () => {
        const jobModel = {
            get: vi
                .fn()
                .mockResolvedValue({ jobStatus: JobStatusType.RUNNING }),
        };
        const aiAgentModel = {
            createWebAppThreadWithPrompt: vi.fn(),
            updateThreadTitle: vi.fn(),
        };
        const schedulerClient = {
            aiAgentReviewRemediationCompile: vi
                .fn()
                .mockResolvedValue({ jobId: 'job-1' }),
            aiAgentReviewRemediationRun: vi.fn(),
        };
        const service = makeService({
            jobModel,
            aiAgentModel,
            schedulerClient,
        });

        await service.pollReviewRemediationCompile(payload);

        expect(
            schedulerClient.aiAgentReviewRemediationCompile,
        ).toHaveBeenCalledWith(payload, expect.any(Date));
        expect(
            aiAgentModel.createWebAppThreadWithPrompt,
        ).not.toHaveBeenCalled();
    });

    it('fails the remediation when the compile job errors', async () => {
        const jobModel = {
            get: vi.fn().mockResolvedValue({ jobStatus: JobStatusType.ERROR }),
        };
        const schedulerClient = {
            aiAgentReviewRemediationCompile: vi.fn(),
            aiAgentReviewRemediationRun: vi.fn(),
        };
        const aiAgentReviewClassifierModel = {
            updateReviewRemediationStatus: vi.fn().mockResolvedValue(undefined),
        };
        const service = makeService({
            jobModel,
            schedulerClient,
            aiAgentReviewClassifierModel,
        });

        await service.pollReviewRemediationCompile(payload);

        expect(
            aiAgentReviewClassifierModel.updateReviewRemediationStatus,
        ).toHaveBeenCalledWith({
            remediationUuid: REMEDIATION_UUID,
            organizationUuid: ORGANIZATION_UUID,
            status: 'failed',
            errorMessage: 'Preview project failed to compile',
        });
        expect(
            schedulerClient.aiAgentReviewRemediationCompile,
        ).not.toHaveBeenCalled();
    });

    it('fails the remediation when the compile does not finish in time', async () => {
        const jobModel = { get: vi.fn() };
        const schedulerClient = {
            aiAgentReviewRemediationCompile: vi.fn(),
            aiAgentReviewRemediationRun: vi.fn(),
        };
        const aiAgentReviewClassifierModel = {
            updateReviewRemediationStatus: vi.fn().mockResolvedValue(undefined),
        };
        const service = makeService({
            jobModel,
            schedulerClient,
            aiAgentReviewClassifierModel,
        });

        await service.pollReviewRemediationCompile({
            ...payload,
            startedAt: Date.now() - 11 * 60_000,
        });

        expect(
            aiAgentReviewClassifierModel.updateReviewRemediationStatus,
        ).toHaveBeenCalledWith({
            remediationUuid: REMEDIATION_UUID,
            organizationUuid: ORGANIZATION_UUID,
            status: 'failed',
            errorMessage: 'Preview project did not compile in time',
        });
        expect(jobModel.get).not.toHaveBeenCalled();
        expect(
            schedulerClient.aiAgentReviewRemediationCompile,
        ).not.toHaveBeenCalled();
    });

    it('records a verification_completed event after the remediation run', async () => {
        const aiAgentReviewClassifierModel = {
            createRemediationEvent: vi.fn().mockResolvedValue(undefined),
        };
        const service = makeService({ aiAgentReviewClassifierModel });

        await service.recordReviewRemediationVerified({
            organizationUuid: ORGANIZATION_UUID,
            projectUuid: PREVIEW_PROJECT_UUID,
            userUuid: USER_UUID,
            fingerprint: 'fingerprint-1',
            remediationUuid: REMEDIATION_UUID,
            agentUuid: PREVIEW_AGENT_UUID,
            threadUuid: PREVIEW_THREAD_UUID,
        });

        expect(
            aiAgentReviewClassifierModel.createRemediationEvent,
        ).toHaveBeenCalledWith({
            remediationUuid: REMEDIATION_UUID,
            organizationUuid: ORGANIZATION_UUID,
            event: {
                eventType: 'verification_completed',
                payload: { previewThreadUuid: PREVIEW_THREAD_UUID },
            },
        });
    });

    it('does nothing when the remediation is no longer pr_open', async () => {
        const jobModel = { get: vi.fn() };
        const schedulerClient = {
            aiAgentReviewRemediationCompile: vi.fn(),
            aiAgentReviewRemediationRun: vi.fn(),
        };
        const aiAgentReviewClassifierModel = {
            getReviewRemediation: vi
                .fn()
                .mockResolvedValue(makeRemediation({ status: 'resolved' })),
            updateReviewRemediationStatus: vi.fn().mockResolvedValue(undefined),
        };
        const service = makeService({
            jobModel,
            schedulerClient,
            aiAgentReviewClassifierModel,
        });

        await service.pollReviewRemediationCompile(payload);

        expect(jobModel.get).not.toHaveBeenCalled();
        expect(
            aiAgentReviewClassifierModel.updateReviewRemediationStatus,
        ).not.toHaveBeenCalled();
        expect(
            schedulerClient.aiAgentReviewRemediationCompile,
        ).not.toHaveBeenCalled();
    });
});

const reviewPayload = {
    fingerprint: 'fingerprint-1',
    organizationUuid: ORGANIZATION_UUID,
    projectUuid: PROJECT_UUID,
    userUuid: USER_UUID,
    remediationUuid: REMEDIATION_UUID,
};
const reviewMarker = {
    userUuid: USER_UUID,
    organizationUuid: ORGANIZATION_UUID,
    projectUuid: PROJECT_UUID,
};
const compilePayload = {
    ...reviewPayload,
    previewProjectUuid: PREVIEW_PROJECT_UUID,
    compileJobUuid: COMPILE_JOB_UUID,
    startedAt: Date.now(),
};
const previewPayload = {
    ...reviewPayload,
    prUrl: PR_URL,
    startedAt: Date.now(),
};

const makeAuthorityFixture = () => {
    const userModel = {
        findSessionUserAndOrgByUuid: vi.fn().mockResolvedValue(makeAdminUser()),
        findServiceAccountByUserUuid: vi.fn().mockResolvedValue(undefined),
    };
    const agentActionLogModel = { insert: vi.fn() };
    const featureFlagService = {
        get: vi.fn().mockResolvedValue({ enabled: false }),
    };
    const service = makeService({
        userModel,
        agentActionLogModel,
        featureFlagService,
    });
    return {
        service,
        userModel,
        agentActionLogModel,
        featureFlagService,
        model: vi.mocked(service['aiAgentReviewClassifierModel']),
        agent: vi.mocked(service['aiAgentModel']),
        scheduler: vi.mocked(service['schedulerClient']),
    };
};

const prepareClick = (
    h: ReturnType<typeof makeAuthorityFixture>,
    retest: boolean,
) => {
    const { model, scheduler } = h;
    model.getReviewItem.mockResolvedValue(
        makeReviewItem({
            organizationUuid: ORGANIZATION_UUID,
            projectUuid: PROJECT_UUID,
            agentUuid: AGENT_UUID,
            latestFinding: makeLatestFinding(),
            remediation: retest
                ? makeRemediation({ previewProjectUuid: PREVIEW_PROJECT_UUID })
                : null,
        }),
    );
    model.getPromptText = vi.fn().mockResolvedValue('Show revenue');
    model.createReviewRemediation = vi
        .fn()
        .mockResolvedValue(makeRemediation());
    scheduler.aiAgentReviewWriteback = vi
        .fn()
        .mockResolvedValue({ jobId: 'job-1' });
    vi.mocked(
        h.service['githubAppInstallationsModel'].findInstallationId,
    ).mockResolvedValue('installation-1');
    vi.mocked(h.service['projectModel'].get).mockResolvedValue({
        dbtConnection: { type: DbtProjectType.GITHUB, repository: 'acme/dbt' },
    } as Awaited<ReturnType<(typeof h.service)['projectModel']['get']>>);
    vi.spyOn(h.service, 'getReviewItem').mockResolvedValue(makeReviewItem());
    vi.spyOn(h.service, 'getReviewItemActivity').mockResolvedValue({
        events: [],
        liveState: null,
        liveMessage: null,
        verdictStale: false,
    });
};

const expectNoAuthorityReads = (h: ReturnType<typeof makeAuthorityFixture>) => {
    expect(h.userModel.findServiceAccountByUserUuid).not.toHaveBeenCalled();
    expect(h.agentActionLogModel.insert).not.toHaveBeenCalled();
    expect(h.featureFlagService.get).not.toHaveBeenCalled();
};

describe('review jobs without an agent work marker', () => {
    it.each([false, true])(
        'keeps the click payload when Retest=%s',
        async (retest) => {
            const h = makeAuthorityFixture();
            prepareClick(h, retest);
            if (retest)
                await h.service.retestReviewRemediation(
                    makeAdminUser(),
                    'fingerprint-1',
                );
            else
                await h.service.createReviewItemWriteback(
                    makeAdminUser(),
                    'fingerprint-1',
                );
            expect(h.featureFlagService.get).toHaveBeenCalledExactlyOnceWith({
                user: expect.objectContaining({
                    userUuid: USER_UUID,
                    organizationUuid: ORGANIZATION_UUID,
                }),
                featureFlagId: FeatureFlags.AgentIdentity,
            });
            const queued = retest
                ? h.scheduler.aiAgentReviewRemediationCompile
                : h.scheduler.aiAgentReviewWriteback;
            expect(queued).toHaveBeenCalledExactlyOnceWith(
                retest
                    ? { ...compilePayload, startedAt: expect.any(Number) }
                    : reviewPayload,
            );
            expect(
                h.userModel.findSessionUserAndOrgByUuid,
            ).not.toHaveBeenCalled();
        },
    );

    it('keeps writeback reads, writes and the compile payload', async () => {
        const h = makeAuthorityFixture();
        await h.service.runReviewItemWritebackJob(reviewPayload);
        expect(h.userModel.findSessionUserAndOrgByUuid).toHaveBeenCalledTimes(
            1,
        );
        expectNoAuthorityReads(h);
        expect(
            h.model.updateReviewRemediationStatus,
        ).toHaveBeenCalledExactlyOnceWith({
            remediationUuid: REMEDIATION_UUID,
            organizationUuid: ORGANIZATION_UUID,
            status: 'running',
        });
        expect(h.model.setReviewItemPrLink).toHaveBeenCalledTimes(1);
        expect(h.model.setReviewRemediationPullRequest).toHaveBeenCalledTimes(
            1,
        );
        expect(h.model.createRemediationEvent).toHaveBeenCalledTimes(1);
        expect(h.model.setReviewItemWritebackStatus).toHaveBeenCalledTimes(1);
        expect(
            h.scheduler.aiAgentReviewRemediationCompile,
        ).toHaveBeenCalledExactlyOnceWith({
            ...compilePayload,
            startedAt: expect.any(Number),
        });
        expect(
            h.service['writebackPreviewService'].createPreviewForPullRequest,
        ).toHaveBeenCalledWith({
            user: expect.anything(),
            projectUuid: PROJECT_UUID,
            prUrl: PR_URL,
        });
    });

    it.each(['compile', 'preview'] as const)(
        'keeps %s completion reads and writes',
        async (poll) => {
            const h = makeAuthorityFixture();
            vi.mocked(getPullRequestComments).mockResolvedValue([
                `Preview ready: ${SITE_URL}/projects/${PREVIEW_PROJECT_UUID}/home`,
            ]);
            if (poll === 'compile')
                await h.service.pollReviewRemediationCompile(compilePayload);
            else await h.service.pollReviewRemediationPreview(previewPayload);
            expect(
                h.userModel.findSessionUserAndOrgByUuid,
            ).not.toHaveBeenCalled();
            expectNoAuthorityReads(h);
            expect(h.model.getReviewRemediation).toHaveBeenCalledTimes(2);
            expect(h.model.createRemediationEvent).toHaveBeenCalledTimes(
                poll === 'compile' ? 1 : 0,
            );
            expect(h.agent.createWebAppThreadWithPrompt).toHaveBeenCalledTimes(
                1,
            );
            expect(h.agent.updateThreadTitle).toHaveBeenCalledTimes(1);
            expect(
                h.model.setReviewRemediationPreviewThread,
            ).toHaveBeenCalledTimes(1);
            expect(
                h.scheduler.aiAgentReviewRemediationRun,
            ).toHaveBeenCalledExactlyOnceWith({
                ...reviewPayload,
                projectUuid: PREVIEW_PROJECT_UUID,
                agentUuid: PREVIEW_AGENT_UUID,
                threadUuid: PREVIEW_THREAD_UUID,
            });
            expect(
                h.model.updateReviewRemediationStatus,
            ).not.toHaveBeenCalled();
        },
    );
});

const prepareGuardedPreview = (
    h: ReturnType<typeof makeAuthorityFixture>,
    published: string[] = [],
) => {
    vi.mocked(
        h.service['writebackPreviewService'].createPreviewForPullRequest,
    ).mockImplementation(async ({ assertPublishAllowed }) => {
        if (assertPublishAllowed) await assertPublishAllowed();
        published.push('preview');
        if (assertPublishAllowed) await assertPublishAllowed();
        published.push('comment');
        return {
            previewProjectUuid: PREVIEW_PROJECT_UUID,
            previewUrl: `${SITE_URL}/projects/${PREVIEW_PROJECT_UUID}/home`,
            compileJobUuid: COMPILE_JOB_UUID,
        };
    });
};

const prepareProjectContext = (
    h: ReturnType<typeof makeAuthorityFixture>,
    published: string[] = [],
) => {
    h.model.getReviewItem.mockResolvedValue(
        makeReviewItem({
            primaryRootCause: 'project_context',
            source: 'memory',
            latestFinding: null,
            projectContextEntry: {
                op: 'create',
                id: null,
                kind: 'definition',
                content: 'Revenue means completed orders.',
                terms: ['revenue'],
                objects: [],
            },
        }),
    );
    const contextService = h.service['projectContextService'];
    const pullRequests = h.service['pullRequestsModel'];
    contextService.writebackEntry = vi
        .fn()
        .mockImplementation(async ({ assertPublishAllowed }) => {
            if (assertPublishAllowed) await assertPublishAllowed();
            published.push('branch');
            if (assertPublishAllowed) await assertPublishAllowed();
            published.push('commit');
            if (assertPublishAllowed) await assertPublishAllowed();
            published.push('pull request');
            return { prUrl: PR_URL, prNumber: 42, owner: 'acme', repo: 'dbt' };
        });
    pullRequests.findOrCreate = vi
        .fn()
        .mockResolvedValue({ pullRequestUuid: 'pull-request-1' });
};

describe('review job authority', () => {
    it.each([false, true])(
        'marks the clicking person when Retest=%s',
        async (retest) => {
            const h = makeAuthorityFixture();
            prepareClick(h, retest);
            h.featureFlagService.get.mockResolvedValue({ enabled: true });
            if (retest)
                await h.service.retestReviewRemediation(
                    makeAdminUser(),
                    'fingerprint-1',
                );
            else
                await h.service.createReviewItemWriteback(
                    makeAdminUser(),
                    'fingerprint-1',
                );
            expect(h.featureFlagService.get).toHaveBeenCalledExactlyOnceWith({
                user: expect.objectContaining({
                    userUuid: USER_UUID,
                    organizationUuid: ORGANIZATION_UUID,
                }),
                featureFlagId: FeatureFlags.AgentIdentity,
            });
            const queued = retest
                ? h.scheduler.aiAgentReviewRemediationCompile
                : h.scheduler.aiAgentReviewWriteback;
            expect(queued).toHaveBeenCalledWith({
                ...(retest
                    ? { ...compilePayload, startedAt: expect.any(Number) }
                    : reviewPayload),
                agentWork: reviewMarker,
            });
        },
    );

    it.each(['inactive', 'malformed', 'missing', 'check error'] as const)(
        'settles writeback on %s at the start',
        async (reason) => {
            const h = makeAuthorityFixture();
            vi.mocked(Sentry.captureException).mockClear();
            const failure = new Error('private database failure');
            if (reason === 'inactive')
                h.userModel.findSessionUserAndOrgByUuid.mockResolvedValue({
                    ...makeAdminUser(),
                    isActive: false,
                });
            if (reason === 'missing')
                h.userModel.findSessionUserAndOrgByUuid.mockRejectedValue(
                    new InvalidUser('private membership error'),
                );
            if (reason === 'check error')
                h.userModel.findSessionUserAndOrgByUuid.mockRejectedValue(
                    failure,
                );
            const run = h.service.runReviewItemWritebackJob({
                ...reviewPayload,
                agentWork: {
                    ...reviewMarker,
                    ...(reason === 'malformed' ? { projectUuid: 'wrong' } : {}),
                },
            });
            if (reason === 'check error')
                await expect(run).rejects.toThrow(
                    WRITEBACK_AGENT_ACCESS_CHECK_FAILED_MESSAGE,
                );
            else await expect(run).resolves.toBeUndefined();
            const message =
                reason === 'check error'
                    ? WRITEBACK_AGENT_ACCESS_CHECK_FAILED_MESSAGE
                    : WRITEBACK_AGENT_ACCESS_REFUSED_MESSAGE;
            expect(
                h.model.updateReviewRemediationStatus,
            ).toHaveBeenLastCalledWith({
                organizationUuid: ORGANIZATION_UUID,
                remediationUuid: REMEDIATION_UUID,
                status: 'failed',
                errorMessage: message,
            });
            expect(
                h.model.setReviewItemWritebackStatus,
            ).toHaveBeenLastCalledWith(
                expect.objectContaining({ status: 'failed', message }),
            );
            expect(
                h.service['aiAgentService'].generateAgentThreadResponse,
            ).not.toHaveBeenCalled();
            expect(h.model.setReviewItemPrLink).not.toHaveBeenCalled();
            expect(
                h.scheduler.aiAgentReviewRemediationCompile,
            ).not.toHaveBeenCalled();
            expect(h.featureFlagService.get).not.toHaveBeenCalled();
            expect(Sentry.captureException).not.toHaveBeenCalled();
        },
    );

    it.each([false, true])(
        'preserves the continuation marker without added person loads (marked=%s)',
        async (marked) => {
            const h = makeAuthorityFixture();
            h.agent.getToolResultsForPrompt.mockReset().mockResolvedValue([
                {
                    toolName: 'editDbtProject',
                    toolType: 'built-in',
                    result: 'pending',
                    metadata: {
                        status: 'pending',
                        aiWritebackRunUuid: 'run-1',
                    },
                } as never,
            ]);
            h.scheduler.aiAgentReviewWriteback = vi.fn();
            const payload = {
                ...reviewPayload,
                ...(marked ? { agentWork: reviewMarker } : {}),
            };
            await h.service.runReviewItemWritebackJob(payload);
            expect(
                h.scheduler.aiAgentReviewWriteback,
            ).toHaveBeenCalledExactlyOnceWith(payload, expect.any(Date), true);
            expect(
                h.userModel.findSessionUserAndOrgByUuid,
            ).toHaveBeenCalledTimes(1);
            expectNoAuthorityReads(h);
            expect(h.model.setReviewItemPrLink).not.toHaveBeenCalled();
        },
    );

    it.each(['semantic', 'project context'] as const)(
        'checks each %s publish and preserves the compile marker',
        async (path) => {
            const h = makeAuthorityFixture();
            if (path === 'project context') prepareProjectContext(h);
            prepareGuardedPreview(h);
            await h.service.runReviewItemWritebackJob({
                ...reviewPayload,
                agentWork: reviewMarker,
            });
            expect(
                h.userModel.findSessionUserAndOrgByUuid,
            ).toHaveBeenCalledTimes(path === 'semantic' ? 9 : 12);
            expect(
                h.scheduler.aiAgentReviewRemediationCompile,
            ).toHaveBeenCalledExactlyOnceWith({
                ...compilePayload,
                startedAt: expect.any(Number),
                agentWork: reviewMarker,
            });
            expectNoAuthorityReads(h);
        },
    );

    it('allows an inactive service account principal', async () => {
        const h = makeAuthorityFixture();
        h.userModel.findSessionUserAndOrgByUuid.mockResolvedValue({
            ...makeAdminUser(),
            isActive: false,
        });
        h.userModel.findServiceAccountByUserUuid.mockResolvedValue({
            uuid: 'service-account',
        });
        prepareGuardedPreview(h);
        await h.service.runReviewItemWritebackJob({
            ...reviewPayload,
            agentWork: reviewMarker,
        });
        expect(h.model.setReviewItemWritebackStatus).toHaveBeenLastCalledWith(
            expect.objectContaining({ status: 'completed' }),
        );
        expect(h.userModel.findServiceAccountByUserUuid).toHaveBeenCalledTimes(
            9,
        );
        expect(h.agentActionLogModel.insert).not.toHaveBeenCalled();
    });

    it.each([
        ['branch', 2],
        ['commit', 3],
        ['pull request', 4],
        ['PR record', 5],
        ['review link', 6],
        ['remediation link', 7],
        ['event', 8],
        ['preview', 9],
        ['comment', 10],
        ['compile enqueue', 11],
        ['completed status', 12],
    ] as const)('stops before %s after access changes', async (_, load) => {
        const h = makeAuthorityFixture();
        const published: string[] = [];
        prepareProjectContext(h, published);
        prepareGuardedPreview(h, published);
        let loads = 0;
        h.userModel.findSessionUserAndOrgByUuid.mockImplementation(async () => {
            loads += 1;
            return { ...makeAdminUser(), isActive: loads < load };
        });
        await expect(
            h.service.runReviewItemWritebackJob({
                ...reviewPayload,
                agentWork: reviewMarker,
            }),
        ).resolves.toBeUndefined();
        expect(h.userModel.findSessionUserAndOrgByUuid).toHaveBeenCalledTimes(
            load,
        );
        expect(h.model.setReviewItemWritebackStatus).toHaveBeenLastCalledWith(
            expect.objectContaining({
                status: 'failed',
                message: WRITEBACK_AGENT_ACCESS_REFUSED_MESSAGE,
            }),
        );
        expect(h.model.updateReviewRemediationStatus).toHaveBeenLastCalledWith(
            expect.objectContaining({
                status: 'failed',
                errorMessage: WRITEBACK_AGENT_ACCESS_REFUSED_MESSAGE,
            }),
        );
        expect(published).toEqual(
            ['branch', 'commit', 'pull request', 'preview', 'comment'].filter(
                (effect, index) => [2, 3, 4, 9, 10][index] < load,
            ),
        );
        expect(
            h.service['pullRequestsModel'].findOrCreate,
        ).toHaveBeenCalledTimes(load > 5 ? 1 : 0);
        expect(h.model.setReviewItemWritebackStatus).not.toHaveBeenCalledWith(
            expect.objectContaining({ status: 'completed' }),
        );
        expect(h.model.setReviewItemPrLink).toHaveBeenCalledTimes(
            load > 6 ? 1 : 0,
        );
        expect(h.model.setReviewRemediationPullRequest).toHaveBeenCalledTimes(
            load > 7 ? 1 : 0,
        );
        expect(h.model.createRemediationEvent).toHaveBeenCalledTimes(
            load > 8 ? 1 : 0,
        );
        expect(
            h.scheduler.aiAgentReviewRemediationCompile,
        ).toHaveBeenCalledTimes(load > 11 ? 1 : 0);
    });

    it.each(['compile', 'preview'] as const)(
        '%s checks only on completion after thirty reschedules',
        async (poll) => {
            const h = makeAuthorityFixture();
            vi.mocked(h.service['jobModel'].get).mockResolvedValue({
                jobStatus: JobStatusType.RUNNING,
            } as never);
            vi.mocked(getPullRequestComments).mockResolvedValue([]);
            const payload = {
                ...(poll === 'compile' ? compilePayload : previewPayload),
                agentWork: reviewMarker,
            };
            const run = () =>
                poll === 'compile'
                    ? h.service.pollReviewRemediationCompile({
                          ...compilePayload,
                          agentWork: reviewMarker,
                      })
                    : h.service.pollReviewRemediationPreview({
                          ...previewPayload,
                          agentWork: reviewMarker,
                      });
            await Array.from({ length: 30 }).reduce(async (previous) => {
                await previous;
                await run();
            }, Promise.resolve());
            expect(
                h.userModel.findSessionUserAndOrgByUuid,
            ).not.toHaveBeenCalled();
            const reschedule =
                poll === 'compile'
                    ? h.scheduler.aiAgentReviewRemediationCompile
                    : h.scheduler.aiAgentReviewRemediationPreview;
            expect(reschedule).toHaveBeenCalledTimes(30);
            expect(reschedule).toHaveBeenLastCalledWith(
                payload,
                expect.any(Date),
            );
            vi.mocked(h.service['jobModel'].get).mockResolvedValue({
                jobStatus: JobStatusType.DONE,
            } as never);
            vi.mocked(getPullRequestComments).mockResolvedValue([
                `Preview ready: ${SITE_URL}/projects/${PREVIEW_PROJECT_UUID}/home`,
            ]);
            await run();
            expect(
                h.userModel.findSessionUserAndOrgByUuid,
            ).toHaveBeenCalledTimes(5);
            expect(
                h.scheduler.aiAgentReviewRemediationRun,
            ).toHaveBeenCalledExactlyOnceWith({
                ...reviewPayload,
                projectUuid: PREVIEW_PROJECT_UUID,
                agentUuid: PREVIEW_AGENT_UUID,
                threadUuid: PREVIEW_THREAD_UUID,
                agentWork: {
                    ...reviewMarker,
                    projectUuid: PREVIEW_PROJECT_UUID,
                },
            });
            expectNoAuthorityReads(h);
        },
    );

    it.each(['compile', 'preview'] as const)(
        '%s stops on inactive completion without a thread or reschedule',
        async (poll) => {
            const h = makeAuthorityFixture();
            h.userModel.findSessionUserAndOrgByUuid.mockResolvedValue({
                ...makeAdminUser(),
                isActive: false,
            });
            vi.mocked(getPullRequestComments).mockResolvedValue([
                `Preview ready: ${SITE_URL}/projects/${PREVIEW_PROJECT_UUID}/home`,
            ]);
            await (poll === 'compile'
                ? h.service.pollReviewRemediationCompile({
                      ...compilePayload,
                      agentWork: reviewMarker,
                  })
                : h.service.pollReviewRemediationPreview({
                      ...previewPayload,
                      agentWork: reviewMarker,
                  }));
            expect(
                h.model.updateReviewRemediationStatus,
            ).toHaveBeenCalledExactlyOnceWith({
                organizationUuid: ORGANIZATION_UUID,
                remediationUuid: REMEDIATION_UUID,
                status: 'failed',
                errorMessage: WRITEBACK_AGENT_ACCESS_REFUSED_MESSAGE,
            });
            expect(h.model.createRemediationEvent).not.toHaveBeenCalled();
            expect(h.agent.createWebAppThreadWithPrompt).not.toHaveBeenCalled();
            expect(
                h.model.setReviewRemediationPreviewThread,
            ).not.toHaveBeenCalled();
            expect(
                h.scheduler.aiAgentReviewRemediationRun,
            ).not.toHaveBeenCalled();
            expect(
                h.scheduler.aiAgentReviewRemediationCompile,
            ).not.toHaveBeenCalled();
            expect(
                h.scheduler.aiAgentReviewRemediationPreview,
            ).not.toHaveBeenCalled();
        },
    );

    it.each(['compile', 'preview'] as const)(
        '%s guards the fallback thread attempt',
        async (poll) => {
            const h = makeAuthorityFixture();
            h.agent.createWebAppThreadWithPrompt.mockImplementationOnce(
                async () => {
                    h.userModel.findSessionUserAndOrgByUuid.mockResolvedValue({
                        ...makeAdminUser(),
                        isActive: false,
                    });
                    throw new Error('seed failed');
                },
            );
            vi.mocked(getPullRequestComments).mockResolvedValue([
                `Preview ready: ${SITE_URL}/projects/${PREVIEW_PROJECT_UUID}/home`,
            ]);
            await (poll === 'compile'
                ? h.service.pollReviewRemediationCompile({
                      ...compilePayload,
                      agentWork: reviewMarker,
                  })
                : h.service.pollReviewRemediationPreview({
                      ...previewPayload,
                      agentWork: reviewMarker,
                  }));
            expect(h.agent.createWebAppThreadWithPrompt).toHaveBeenCalledTimes(
                1,
            );
            expect(h.agent.updateThreadTitle).not.toHaveBeenCalled();
            expect(
                h.model.setReviewRemediationPreviewThread,
            ).not.toHaveBeenCalled();
            expect(
                h.scheduler.aiAgentReviewRemediationRun,
            ).not.toHaveBeenCalled();
            expect(
                h.model.updateReviewRemediationStatus,
            ).toHaveBeenLastCalledWith(
                expect.objectContaining({
                    status: 'failed',
                    errorMessage: WRITEBACK_AGENT_ACCESS_REFUSED_MESSAGE,
                }),
            );
        },
    );
});

describe('review authority failure boundaries', () => {
    it.each(['compile', 'preview'] as const)(
        '%s propagates a check failure through the optional thread catches',
        async (poll) => {
            const h = makeAuthorityFixture();
            h.userModel.findSessionUserAndOrgByUuid
                .mockResolvedValueOnce(makeAdminUser())
                .mockRejectedValue(new Error('private load failure'));
            vi.mocked(getPullRequestComments).mockResolvedValue([
                `Preview ready: ${SITE_URL}/projects/${PREVIEW_PROJECT_UUID}/home`,
            ]);
            const run =
                poll === 'compile'
                    ? h.service.pollReviewRemediationCompile({
                          ...compilePayload,
                          agentWork: reviewMarker,
                      })
                    : h.service.pollReviewRemediationPreview({
                          ...previewPayload,
                          agentWork: reviewMarker,
                      });
            await expect(run).rejects.toThrow(
                WRITEBACK_AGENT_ACCESS_CHECK_FAILED_MESSAGE,
            );
            expect(h.agent.createWebAppThreadWithPrompt).not.toHaveBeenCalled();
            expect(
                h.model.updateReviewRemediationStatus,
            ).toHaveBeenCalledExactlyOnceWith({
                organizationUuid: ORGANIZATION_UUID,
                remediationUuid: REMEDIATION_UUID,
                status: 'failed',
                errorMessage: WRITEBACK_AGENT_ACCESS_CHECK_FAILED_MESSAGE,
            });
            expect(
                h.scheduler.aiAgentReviewRemediationRun,
            ).not.toHaveBeenCalled();
        },
    );

    it.each(['compile', 'preview'] as const)(
        '%s refuses a malformed marker without a person load',
        async (poll) => {
            const h = makeAuthorityFixture();
            const agentWork = { ...reviewMarker, userUuid: 'another-person' };
            vi.mocked(getPullRequestComments).mockResolvedValue([]);
            vi.mocked(h.service['jobModel'].get).mockResolvedValue({
                jobStatus: JobStatusType.RUNNING,
            } as never);
            await (poll === 'compile'
                ? h.service.pollReviewRemediationCompile({
                      ...compilePayload,
                      agentWork,
                  })
                : h.service.pollReviewRemediationPreview({
                      ...previewPayload,
                      agentWork,
                  }));
            expect(
                h.userModel.findSessionUserAndOrgByUuid,
            ).not.toHaveBeenCalled();
            expect(
                h.model.updateReviewRemediationStatus,
            ).toHaveBeenCalledExactlyOnceWith({
                organizationUuid: ORGANIZATION_UUID,
                remediationUuid: REMEDIATION_UUID,
                status: 'failed',
                errorMessage: WRITEBACK_AGENT_ACCESS_REFUSED_MESSAGE,
            });
            expect(
                h.scheduler.aiAgentReviewRemediationRun,
            ).not.toHaveBeenCalled();
            expect(
                h.scheduler.aiAgentReviewRemediationCompile,
            ).not.toHaveBeenCalled();
            expect(
                h.scheduler.aiAgentReviewRemediationPreview,
            ).not.toHaveBeenCalled();
        },
    );

    describe.each(['compile', 'preview'] as const)(
        '%s publish boundaries',
        (poll) => {
            it.each([2, 3, 4, 5])(
                'stops at fresh person load %s',
                async (refuseAt) => {
                    const h = makeAuthorityFixture();
                    let loads = 0;
                    h.userModel.findSessionUserAndOrgByUuid.mockImplementation(
                        async () => {
                            loads += 1;
                            return {
                                ...makeAdminUser(),
                                isActive: loads < refuseAt,
                            };
                        },
                    );
                    vi.mocked(getPullRequestComments).mockResolvedValue([
                        `Preview ready: ${SITE_URL}/projects/${PREVIEW_PROJECT_UUID}/home`,
                    ]);
                    await (poll === 'compile'
                        ? h.service.pollReviewRemediationCompile({
                              ...compilePayload,
                              agentWork: reviewMarker,
                          })
                        : h.service.pollReviewRemediationPreview({
                              ...previewPayload,
                              agentWork: reviewMarker,
                          }));
                    expect(
                        h.agent.createWebAppThreadWithPrompt,
                    ).toHaveBeenCalledTimes(refuseAt > 2 ? 1 : 0);
                    expect(h.agent.updateThreadTitle).toHaveBeenCalledTimes(
                        refuseAt > 3 ? 1 : 0,
                    );
                    expect(
                        h.model.setReviewRemediationPreviewThread,
                    ).toHaveBeenCalledTimes(refuseAt > 4 ? 1 : 0);
                    expect(
                        h.scheduler.aiAgentReviewRemediationRun,
                    ).not.toHaveBeenCalled();
                    expect(
                        h.model.updateReviewRemediationStatus,
                    ).toHaveBeenCalledExactlyOnceWith({
                        organizationUuid: ORGANIZATION_UUID,
                        remediationUuid: REMEDIATION_UUID,
                        status: 'failed',
                        errorMessage: WRITEBACK_AGENT_ACCESS_REFUSED_MESSAGE,
                    });
                },
            );
        },
    );

    it('checks again before starting the semantic agent turn', async () => {
        const h = makeAuthorityFixture();
        h.userModel.findSessionUserAndOrgByUuid
            .mockResolvedValueOnce(makeAdminUser())
            .mockResolvedValue({ ...makeAdminUser(), isActive: false });
        await h.service.runReviewItemWritebackJob({
            ...reviewPayload,
            agentWork: reviewMarker,
        });
        expect(
            h.service['aiAgentService'].generateAgentThreadResponse,
        ).not.toHaveBeenCalled();
        expect(h.model.setReviewItemWritebackStatus).toHaveBeenLastCalledWith(
            expect.objectContaining({
                status: 'failed',
                message: WRITEBACK_AGENT_ACCESS_REFUSED_MESSAGE,
            }),
        );
    });

    it.each([2, 3, 0])(
        'checks the no-change resolved and completed writes (refuseAt=%s)',
        async (refuseAt) => {
            const h = makeAuthorityFixture();
            h.agent.getToolResultsForPrompt.mockReset().mockResolvedValue([
                {
                    toolName: 'editDbtProject',
                    toolType: 'built-in',
                    result: 'No changes',
                    metadata: { status: 'success', prUrl: null },
                } as never,
            ]);
            h.model.getThreadWritebackPullRequests.mockResolvedValue(new Map());
            let loads = 0;
            h.userModel.findSessionUserAndOrgByUuid.mockImplementation(
                async () => {
                    loads += 1;
                    return {
                        ...makeAdminUser(),
                        isActive: refuseAt === 0 || loads < refuseAt,
                    };
                },
            );
            await h.service.runReviewItemWritebackJob({
                ...reviewPayload,
                agentWork: reviewMarker,
            });
            expect(
                h.userModel.findSessionUserAndOrgByUuid,
            ).toHaveBeenCalledTimes(refuseAt || 3);
            const statuses =
                h.model.updateReviewRemediationStatus.mock.calls.map(
                    ([args]) => args.status,
                );
            const expectedStatuses = ['running'];
            if (refuseAt !== 2) expectedStatuses.push('resolved');
            if (refuseAt) expectedStatuses.push('failed');
            expect(statuses).toEqual(expectedStatuses);
            expect(
                h.model.setReviewItemWritebackStatus,
            ).toHaveBeenLastCalledWith(
                expect.objectContaining({
                    status: refuseAt ? 'failed' : 'completed',
                }),
            );
        },
    );

    it.each(['compile', 'preview'] as const)(
        'keeps unmarked %s reschedules query-free',
        async (poll) => {
            const h = makeAuthorityFixture();
            vi.mocked(getPullRequestComments).mockResolvedValue([]);
            vi.mocked(h.service['jobModel'].get).mockResolvedValue({
                jobStatus: JobStatusType.RUNNING,
            } as never);
            await (poll === 'compile'
                ? h.service.pollReviewRemediationCompile(compilePayload)
                : h.service.pollReviewRemediationPreview(previewPayload));
            expect(
                h.userModel.findSessionUserAndOrgByUuid,
            ).not.toHaveBeenCalled();
            expectNoAuthorityReads(h);
            expect(
                h.model.updateReviewRemediationStatus,
            ).not.toHaveBeenCalled();
            const reschedule =
                poll === 'compile'
                    ? h.scheduler.aiAgentReviewRemediationCompile
                    : h.scheduler.aiAgentReviewRemediationPreview;
            expect(reschedule).toHaveBeenCalledExactlyOnceWith(
                poll === 'compile' ? compilePayload : previewPayload,
                expect.any(Date),
            );
        },
    );
});
