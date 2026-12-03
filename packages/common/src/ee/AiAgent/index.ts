import { z } from 'zod';
import type {
    AnyType,
    ApiExecuteAsyncMetricQueryResults,
    ApiExecuteAsyncSqlQueryResults,
    ApiSuccess,
    ApiSuccessEmpty,
    CacheMetadata,
    ItemsMap,
    KnexPaginatedData,
    MetricSourcedMergeQuery,
    ToolDashboardV2Args,
    ToolName,
    ToolRunQueryArgs,
} from '../..';
import { type UUID } from '../../types/api/uuid';
import {
    MAX_RETENTION_WINDOW_HOURS,
    MIN_RETENTION_WINDOW_HOURS,
} from '../../types/dataRetention';
import { type QueryNodeId } from '../../types/querySources';
import { type ResultColumn } from '../../types/results';
import assertUnreachable from '../../utils/assertUnreachable';
import { type AllVizChartConfig } from '../../visualizations/types';
import { type AiAgentReviewItemStatus } from './aiAgentReviewClassifierTypes';
import { type AiEvalRunResultAssessment } from './aiEvalAssessment';
import {
    type SlackNativeChartImageReason,
    type SlackNativeChartRoute,
} from './chartConfig/slack';
import { type AiComposerChartArtifactConfig } from './composerArtifact';
import { type AiProjectContextTypedObjectRef } from './projectContext';
import {
    type AiAgentBattleProfile,
    type AiAgentModelConfig,
    type AiAgentPromptLoadout,
    type AiPromptContext,
    type AiPromptContextInput,
    type AiPromptResponseTiming,
    type AiPromptTokenUsage,
    type AiThreadBinding,
    type AiThreadBindingSummary,
    type AiThreadCreatedFrom,
    type AiThreadMetadata,
} from './requestTypes';
import { type AgentToolOutput } from './schemas';
import type {
    PersistedMergeRunQueryPayload,
    PersistedRunQueryPayload,
} from './schemas/persistedRunQueryArgs';
import { ToolNameSchema } from './schemas/visualizations';
import { type AiMetricQuery, type AiResultType } from './types';

export * from './adminTypes';
export * from './aiEvalAssessment';
export * from './canonicalizeAiMerge';
export * from './chartConfig/slack';
export * from './chartConfig/web';
export * from './constants';
export * from './coder';
export * from './composerArtifact';
export * from './nodeCitations';
export * from './composerChartSave';
export * from './composerChartVizConfig';
export * from './composerMergeChart';
export * from './composerSemanticArtifact';
export * from './composerViz';
export * from './composerVizPanel';
export * from './dashboardContext';
export * from './dashboardLayout';
export * from './aiAgentReviewClassifierTypes';
export * from './documentTypes';
export * from './skillTypes';
export * from './threadFileTypes';
export * from './skillValidation';
export * from './filterExploreByTags';
export * from './projectContext';
export * from './pageContent';
export * from './requestTypes';
export * from './semanticStudioProposals';
export * from './schemas';
export * from './schemas/agentReadiness';
export * from './schemas/agentSuggestions';
export * from './types';
export * from './utils';
export * from './validators';

export type AiMcpServerAuthType = 'none' | 'bearer' | 'oauth';
export type AiMcpCredentialScope = 'shared' | 'user';
export type AiMcpServerConnectionStatus =
    | 'not_connected'
    | 'connecting'
    | 'connected'
    | 'error';

export type AiMcpServer = {
    uuid: string;
    projectUuid: string;
    name: string;
    url: string;
    iconUrl: string | null;
    authType: AiMcpServerAuthType;
    allowOAuthCredentialSharing: boolean;
    hasCredentials: boolean;
    credentialScope: AiMcpCredentialScope | null;
    connectionStatus: AiMcpServerConnectionStatus | null;
    error: string | null;
    connectedByUserUuid: string | null;
    createdAt: Date;
    updatedAt: Date;
};

export type AiMcpServerTool = {
    uuid: string;
    mcpServerUuid: string;
    toolName: string;
    title: string | null;
    description: string | null;
    inputSchema: unknown;
    annotations: unknown | null;
    meta: unknown | null;
    createdAt: Date;
    updatedAt: Date;
};

export type AiMcpServerToolInput = Pick<
    AiMcpServerTool,
    | 'toolName'
    | 'title'
    | 'description'
    | 'inputSchema'
    | 'annotations'
    | 'meta'
>;

export type AiAgentMcpServerTool = AiMcpServerTool & {
    agentUuid: string;
    enabled: boolean;
};

export type AiAgentMcpServerToolUpdate = Pick<
    AiAgentMcpServerTool,
    'toolName' | 'enabled'
>;

export type AiAgentIntegration = {
    type: 'slack';
    channelId: string;
    /**
     * Service account whose permissions this channel uses; null means each
     * person's own. Always returned; optional on input, where omitting it
     * keeps the channel's current value.
     */
    serviceAccountUuid?: string | null;
};

const aiAgentUserAccessDetailSchema = z.object({
    userUuid: z.string(),
    firstName: z.string(),
    lastName: z.string(),
    email: z.string(),
});

export const baseAgentSchema = z.object({
    uuid: z.string(),
    projectUuid: z.string(),
    organizationUuid: z.string(),

    name: z.string(),
    // 'semantic_studio' is the built-in agent behind Semantic Studio's chat.
    kind: z.enum(['user', 'semantic_studio']),
    description: z.string().nullable(),
    imageUrl: z.string().url().nullable(),
    imageUrlSource: z.enum(['upload', 'url']).nullable(),

    tags: z.array(z.string()).nullable(),

    integrations: z.array(
        z.object({
            type: z.literal('slack'),
            channelId: z.string(),
            serviceAccountUuid: z.string().nullable().optional(),
        }),
    ),

    createdAt: z.coerce.date(),
    updatedAt: z.coerce.date(),

    instruction: z
        .string()
        .max(
            8192, // 8kb
            'Custom instruction is too long. Maximum allowed is 8,100 characters.',
        )
        .nullable(),
    provider: z.string(),
    model: z.string(),
    groupAccess: z.array(z.string()),
    userAccess: z.array(z.string()),
    // The users in `userAccess`, with the name and email the settings form
    // shows on each pill. Resolved by the server; not accepted on writes.
    userAccessDetails: z.array(aiAgentUserAccessDetailSchema),
    spaceAccess: z.array(z.string()),
    enableDataAccess: z.boolean(),
    enableSelfImprovement: z.boolean(),
    enableContentTools: z.boolean(),
    enableUserContext: z.boolean(),
    enableSqlMode: z.boolean(),
    enableSqlAutoApproval: z.boolean(),
    enableComposerQueries: z.boolean(),
    adminOnly: z.boolean(),
    modelConfig: z.custom<AiAgentModelConfig>().nullable(),
    // AI provider credential this agent's prompts run on. Null means the
    // project or organization selection applies.
    providerCredentialUuid: z.string().nullable(),
    version: z.number(),
    threadRetentionHours: z
        .number()
        .int()
        .min(MIN_RETENTION_WINDOW_HOURS)
        .max(MAX_RETENTION_WINDOW_HOURS)
        .nullable(),
});

export type BaseAiAgent = z.infer<typeof baseAgentSchema>;

export type AiAgentUserAccessDetail = z.infer<
    typeof aiAgentUserAccessDetailSchema
>;

export type AiAgent = Pick<
    BaseAiAgent,
    | 'uuid'
    | 'projectUuid'
    | 'organizationUuid'
    | 'integrations'
    | 'tags'
    | 'name'
    | 'kind'
    | 'description'
    | 'createdAt'
    | 'updatedAt'
    | 'instruction'
    | 'imageUrl'
    | 'imageUrlSource'
    | 'groupAccess'
    | 'userAccess'
    | 'userAccessDetails'
    | 'spaceAccess'
    | 'enableDataAccess'
    | 'enableSelfImprovement'
    | 'enableContentTools'
    | 'enableUserContext'
    | 'enableSqlMode'
    | 'enableSqlAutoApproval'
    | 'enableComposerQueries'
    | 'adminOnly'
    | 'modelConfig'
    | 'providerCredentialUuid'
    | 'version'
    | 'threadRetentionHours'
>;

export type AiAgentSummary = Pick<
    AiAgent,
    | 'uuid'
    | 'name'
    | 'kind'
    | 'description'
    | 'integrations'
    | 'tags'
    | 'projectUuid'
    | 'organizationUuid'
    | 'createdAt'
    | 'updatedAt'
    | 'instruction'
    | 'imageUrl'
    | 'imageUrlSource'
    | 'groupAccess'
    | 'userAccess'
    | 'userAccessDetails'
    | 'spaceAccess'
    | 'enableDataAccess'
    | 'enableSelfImprovement'
    | 'enableContentTools'
    | 'enableUserContext'
    | 'enableSqlMode'
    | 'enableSqlAutoApproval'
    | 'enableComposerQueries'
    | 'adminOnly'
    | 'modelConfig'
    | 'providerCredentialUuid'
    | 'version'
    | 'threadRetentionHours'
>;

// An empty spaceAccess list means the agent is unrestricted (all spaces).
export const isSpaceRestrictedAgent = (
    agent: Pick<AiAgent, 'spaceAccess'>,
): boolean => agent.spaceAccess.length > 0;

export const hasAiAgentAccessToSpace = (
    agent: Pick<AiAgent, 'spaceAccess'>,
    spaceUuid: string,
): boolean =>
    !isSpaceRestrictedAgent(agent) || agent.spaceAccess.includes(spaceUuid);

export type AiAgentUser = {
    uuid: string;
    name: string;
};

export type AiThreadCompaction = {
    uuid: string;
    threadUuid: string;
    compactedThroughPromptUuid: string;
    triggeringPromptUuid: string;
    createdAt: string;
};

export type AiAgentMessageUser<TUser extends AiAgentUser = AiAgentUser> = {
    role: 'user';
    uuid: string;
    threadUuid: string;
    message: string; // ai_prompt.prompt
    createdAt: string;

    user: TUser;
    context: AiPromptContext;
    steers: AiPromptSteer[];
    /**
     * Hidden turn: the agent received and responded to this prompt, but the UI
     * should not render its user bubble (e.g. the post-merge migration prompt
     * injected from the writeback PR card).
     */
    hidden: boolean;
};

export type AiPromptSteer = {
    uuid: string;
    promptUuid: string;
    message: string;
    createdAt: string;
    consumedAt: string | null;
    consumedStep: number | null;
};

export type AiAgentMessageAssistantArtifact = Pick<
    AiArtifact,
    | 'artifactUuid'
    | 'versionNumber'
    | 'versionUuid'
    | 'title'
    | 'description'
    | 'artifactType'
>;

export type AiAgentJevDecision = {
    outcome:
        | 'intent'
        | 'compound'
        | 'needs_values'
        | 'clarify'
        | 'not_an_edit'
        | 'unresolved'
        | 'unavailable'
        | 'routed'
        | 'instant_reply';
    /** True when the edit was applied without the agent. */
    applied: boolean;
    /** Why the edit could not be resolved, when JEV tried. */
    reason: string | null;
    /** Why a resolved edit still went to the agent. */
    fallbackReason: string | null;
    /** The resolved edit kind, e.g. filter_values or chart_type. */
    editKind: string | null;
    latencyMs: number;
    /** Options offered when JEV asked a clarifying question; sending `prompt` picks one. */
    choices: AiAgentJevChoice[];
};

export type AiAgentJevChoice = {
    label: string;
    prompt: string;
};

export type AiAgentMessageAssistant = {
    role: 'assistant';
    status: 'idle' | 'pending' | 'error';
    uuid: string;
    threadUuid: string;

    // ai_prompt.response
    message: string | null;
    // ai_prompt.error_message
    errorMessage: string | null;
    interrupted: boolean;
    // ai_prompt.responded_at but this can not be null because
    // we check for null before creating the agent message
    createdAt: string;

    humanScore: number | null;
    humanFeedback?: string | null;

    toolCalls: AiAgentToolCall[];
    toolResults: AiAgentToolResult[];
    reasoning: AiAgentReasoning[];
    savedQueryUuid: string | null;

    artifacts: AiAgentMessageAssistantArtifact[] | null;
    modelConfig: AiAgentModelConfig | null;
    tokenUsage: AiPromptTokenUsage | null;
    responseTiming: AiPromptResponseTiming | null;
    /** What the fast decision model did on this turn; null when it did not run. */
    jevDecision: AiAgentJevDecision | null;
    /** Loadout the turn ran with; null for turns recorded before it was stored. */
    loadout: AiAgentPromptLoadout | null;
};

export type AiAgentMessage<TUser extends AiAgentUser = AiAgentUser> =
    | AiAgentMessageUser<TUser>
    | AiAgentMessageAssistant;

export type AiAgentThreadLiveState = 'working' | 'waiting_for_you' | 'idle';

export type AiAgentThreadStateSource = 'deterministic' | 'classified';

export type AiAgentThreadLiveStatus = {
    threadUuid: string;
    state: AiAgentThreadLiveState;
    stateChangedAt: string | null;
    source: AiAgentThreadStateSource;
};

export type AiAgentThreadFirstMessage = {
    uuid: string;
    message: string;
};

export type AiAgentThreadSummary<TUser extends AiAgentUser = AiAgentUser> = {
    uuid: string;
    agentUuid: string;
    createdAt: string;
    createdFrom: AiThreadCreatedFrom;
    title: string | null;
    titleGeneratedAt: string | null;
    pinnedAt: string | null;
    battleProfile: AiAgentBattleProfile | null;
    /** Null when the thread was created with a binding or context and no prompt yet. */
    firstMessage: AiAgentThreadFirstMessage | null;
    user: TUser;
    liveStatus: AiAgentThreadLiveStatus | null;
    binding: AiThreadBindingSummary | null;
    /** Initial context set at creation. */
    threadContext: string | null;
    /** Caller-supplied labels set at creation; null when none were sent. */
    metadata: AiThreadMetadata | null;
};

export type AiAgentThreadShare = {
    uuid: string;
    nanoid: string;
    threadUuid: string;
    agentUuid: string;
    projectUuid: string;
    organizationUuid: string;
    snapshotPromptUuid: string;
    createdByUserUuid: string;
    createdAt: string;
    revokedAt: string | null;
    shareUrl: string;
};

export type AiAgentThread<TUser extends AiAgentUser = AiAgentUser> =
    AiAgentThreadSummary<TUser> & {
        messages: AiAgentMessage<TUser>[];
        compactions: AiThreadCompaction[];
    };

export type ApiAiAgentResponse = {
    status: 'ok';
    results: AiAgent;
};

export type AiAgentMemorySource = {
    slug: string;
    agentUuid: string | null;
    threadUuid: string;
    threadTitle: string | null;
    threadSummary: string;
};

export type AiAgentMemoryStatus =
    | 'active'
    | 'superseded'
    | 'retired'
    | 'promoted';

export type AiAgentMemoryEditableStatus = 'active' | 'retired';

/**
 * Never affects which memories are recalled: selection, pull, ranking and
 * access all filter on ownership alone. The label IS rendered into the injected
 * fence, so it shapes how the agent treats an entry it already has.
 * `project` means "nominate for review", never "safe to broadcast".
 */
export type AiAgentMemoryScope = 'user' | 'project';

export type AiAgentMemory = {
    uuid: string;
    slug: string;
    title: string;
    rawMemory: string;
    terms: string[];
    objects: AiProjectContextTypedObjectRef[];
    status: AiAgentMemoryStatus;
    scope: AiAgentMemoryScope;
    generatedAt: string;
    citedCount: number;
    provenance:
        | { type: 'source_thread'; source: AiAgentMemorySource }
        | { type: 'consolidated'; sources: AiAgentMemorySource[] };
    replacementSlug: string | null;
    promotionReviewItem: {
        uuid: string;
        status: AiAgentReviewItemStatus;
        blocksNewNomination: boolean;
    } | null;
};

export type ApiAiAgentMemoryResponse = ApiSuccess<AiAgentMemory>;

/** A memory list row as its owner sees it. Not shared with the admin list row. */
export type AiAgentUserMemoryItem = {
    uuid: string;
    slug: string;
    title: string;
    // Memory body, truncated server-side for the list view
    summary: string;
    status: AiAgentMemoryStatus;
    scope: AiAgentMemoryScope;
    // Null when the memory was consolidated across agents
    agent: {
        uuid: string;
        name: string;
        imageUrl: string | null;
    } | null;
    sourceThreadUuid: string | null;
    citedCount: number;
    lastCitedAt: string | null;
    pulledCount: number;
    lastPulledAt: string | null;
    generatedAt: string;
};

export type AiAgentUserMemoriesSummary = {
    memories: AiAgentUserMemoryItem[];
};

export type ApiAiAgentUserMemoriesResponse = ApiSuccess<
    KnexPaginatedData<AiAgentUserMemoriesSummary>
>;

/**
 * One curated memory as the consolidation curator sees it. Slug is the only
 * identifier; thread summaries and non-citation counters are absent.
 */
export type AiAgentMemoryConsolidationInputEntry = {
    id: string;
    title: string;
    memory: string;
    terms: string[];
    objects: Array<{
        object: AiProjectContextTypedObjectRef;
        resolved: boolean;
    }>;
    scope: AiAgentMemoryScope;
    cited_count: number;
    age_days: number;
    generated_at: string;
};

export type AiAgentMemoryConsolidationOperation =
    | {
          type: 'merge';
          source_slugs: string[];
          slug: string;
          title: string;
          memory: string;
          terms: string[];
          objects: AiProjectContextTypedObjectRef[];
          reason: string;
      }
    | {
          type: 'promote';
          slug: string;
          reason: string;
      }
    | {
          type: 'supersede';
          loser_slug: string;
          winner_slug: string;
          reason: string;
      }
    | {
          type: 'retire';
          slug: string;
          reason: string;
      };

export type AiAgentMemoryConsolidationOperationType =
    AiAgentMemoryConsolidationOperation['type'];

export const AI_AGENT_MEMORY_CONSOLIDATION_OPERATION_TYPES: ReadonlyArray<AiAgentMemoryConsolidationOperationType> =
    ['merge', 'promote', 'supersede', 'retire'];

export const AI_AGENT_MEMORY_PROMOTION_MIN_CITED_COUNT = 10;

export const hasSufficientPromotionCitations = (citedCount: number): boolean =>
    citedCount >= AI_AGENT_MEMORY_PROMOTION_MIN_CITED_COUNT;

/** The one operation that creates a row. */
export type AiAgentMemoryConsolidationMergeOperation = Extract<
    AiAgentMemoryConsolidationOperation,
    { type: 'merge' }
>;

/**
 * Every existing row an operation names — a merge's sources included. Validation
 * and the apply transaction's locking share it, so the set of rows an operation
 * is checked against can never drift from the set it locks.
 */
export const getAiAgentMemoryConsolidationOperationSlugs = (
    operation: AiAgentMemoryConsolidationOperation,
): string[] => {
    switch (operation.type) {
        case 'merge':
            return operation.source_slugs;
        case 'promote':
            return [operation.slug];
        case 'supersede':
            return [operation.loser_slug, operation.winner_slug];
        case 'retire':
            return [operation.slug];
        default:
            return assertUnreachable(operation, 'Unknown consolidation op');
    }
};

/** Enumerable and content-free, so both the run audit and metrics can label by it. */
export const AI_AGENT_MEMORY_CONSOLIDATION_REJECTION_REASONS = [
    'unknown_slug',
    'duplicate_target',
    'self_supersede',
    'insufficient_sources',
    'insufficient_citations',
    'promotion_conflict',
    'promotion_failed',
    'row_moved',
] as const;

export type AiAgentMemoryConsolidationRejectionReason =
    (typeof AI_AGENT_MEMORY_CONSOLIDATION_REJECTION_REASONS)[number];

export type AiAgentMemoryConsolidationRejection = {
    operation: AiAgentMemoryConsolidationOperation;
    reason: AiAgentMemoryConsolidationRejectionReason;
};

export type AiAgentMemoryConsolidationRunStatus = 'succeeded' | 'failed';

/** Identifies the path that started a consolidation run. */
export const AI_AGENT_MEMORY_CONSOLIDATION_TRIGGERS = [
    'scheduled',
    'manual',
] as const;

export type AiAgentMemoryConsolidationTrigger =
    (typeof AI_AGENT_MEMORY_CONSOLIDATION_TRIGGERS)[number];

export type ApiUpdateAiAgentMemoryStatusRequest = {
    status: AiAgentMemoryEditableStatus;
};

export type ApiUpdateAiAgentMemoryStatusResponse = ApiSuccessEmpty;

export type ApiTriggerAiAgentMemoryDistillResponse = ApiSuccess<{
    jobId: string;
}>;

export type ApiAiAgentAvatarUploadResponse = ApiSuccess<AiAgent>;

export type ApiAiAgentSummaryResponse = {
    status: 'ok';
    results: AiAgentSummary[];
};

export type ApiCreateAiAgent = Pick<
    AiAgent,
    | 'projectUuid'
    | 'integrations'
    | 'tags'
    | 'name'
    | 'description'
    | 'instruction'
    | 'imageUrl'
    | 'groupAccess'
    | 'userAccess'
    | 'spaceAccess'
    | 'enableDataAccess'
    | 'enableSelfImprovement'
    | 'version'
> & {
    enableContentTools?: boolean;
    enableUserContext?: boolean;
    enableSqlMode?: boolean;
    enableSqlAutoApproval?: boolean;
    enableComposerQueries?: boolean;
    adminOnly?: boolean;
    mcpServerUuids?: string[];
    modelConfig?: AiAgentModelConfig | null;
    providerCredentialUuid?: string | null;
    threadRetentionHours?: number | null;
};

/** The agent a project gets when none exists yet, so people can start without configuring one. */
export const getDefaultAiAgent = (projectUuid: string): ApiCreateAiAgent => ({
    name: 'Analytics agent',
    projectUuid,
    description: null,
    integrations: [],
    tags: null,
    instruction: `You are this organization's analytics agent. Help people explore and understand their data, and answer questions with clear, concise analysis. If no explores are available yet, use your warehouse tools to discover the schema and answer with SQL.`,
    imageUrl: null,
    groupAccess: [],
    userAccess: [],
    spaceAccess: [],
    enableDataAccess: true,
    enableSelfImprovement: false,
    enableContentTools: true,
    enableUserContext: true,
    version: 2,
});

export type ApiUpdateAiAgent = Partial<
    Pick<
        AiAgent,
        | 'projectUuid'
        | 'integrations'
        | 'tags'
        | 'name'
        | 'description'
        | 'instruction'
        | 'imageUrl'
        | 'groupAccess'
        | 'userAccess'
        | 'spaceAccess'
        | 'enableDataAccess'
        | 'enableSelfImprovement'
        | 'enableContentTools'
        | 'enableUserContext'
        | 'adminOnly'
        | 'modelConfig'
        | 'version'
    >
> & {
    uuid: string;
    enableSqlMode?: boolean;
    enableSqlAutoApproval?: boolean;
    enableComposerQueries?: boolean;
    mcpServerUuids?: string[];
    // Omitted keeps the current pin; null clears it.
    providerCredentialUuid?: string | null;
    threadRetentionHours?: number | null;
};

export type ApiCreateAiAgentResponse = {
    status: 'ok';
    results: AiAgent;
};

export type ApiCreateAiMcpServer = {
    name: string;
    url: string;
    authType: AiMcpServerAuthType;
    allowOAuthCredentialSharing?: boolean;
    credentialScope?: AiMcpCredentialScope;
    credentials?: {
        bearerToken?: string;
        clientId?: string;
        clientSecret?: string;
    } | null;
};

export type ApiUpdateAiMcpServerCredentialBody = {
    bearerToken: string;
};

export type ApiAiMcpOAuthCredentialRequest = {
    credentialScope?: AiMcpCredentialScope;
};

export type ApiRenameAiMcpServerBody = {
    name: string;
};

export interface AiProjectMcpServer extends AiMcpServer {
    attachedAgentCount: number;
}

export type ApiAiMcpServerListResponse = ApiSuccess<AiMcpServer[]>;
export type ApiAiProjectMcpServerListResponse = ApiSuccess<
    AiProjectMcpServer[]
>;
export type ApiAiMcpServerResponse = ApiSuccess<AiMcpServer>;
export type ApiAiMcpServerToolListResponse = ApiSuccess<AiMcpServerTool[]>;
export type ApiAiAgentMcpServerToolListResponse = ApiSuccess<
    AiAgentMcpServerTool[]
>;
export type ApiUpdateAiAgentMcpServerToolsRequest = {
    toolSettings: AiAgentMcpServerToolUpdate[];
};
export type ApiStartAiMcpOAuthResponse = ApiSuccess<{
    authorizationUrl: string;
}>;

// The hosted GitHub MCP server. The one-click "Connect GitHub" flow points the
// MCP server here and authenticates with the org's GitHub App installation
// token (minted server-side), so no separate OAuth/PAT step is needed.
export const GITHUB_MCP_SERVER_URL = 'https://api.githubcopilot.com/mcp/';
export const GITHUB_MCP_SERVER_NAME = 'GitHub';

// Hostname match rather than exact URL so trailing-slash or path variants
// can't sidestep checks that gate GitHub MCP credentials.
export const isGithubMcpServerUrl = (url: string): boolean => {
    try {
        return (
            new URL(url).hostname === new URL(GITHUB_MCP_SERVER_URL).hostname
        );
    } catch {
        return false;
    }
};

export type ApiConnectGithubMcpServerBody = {
    personalAccessToken: string;
    credentialScope: AiMcpCredentialScope;
};

// 'github_app' mints a short-lived token per run and stores no long-lived
// secret; 'pat' stores a user-provided token, gated by ai-mcp-github-pat.
export type AiMcpGithubConnectMode = 'github_app' | 'pat';

export type AiMcpGithubAvailability = {
    /** @deprecated Use availableModes */
    available: boolean;
    availableModes: AiMcpGithubConnectMode[];
    // A GitHub MCP server (matching GITHUB_MCP_SERVER_URL) already exists for
    // this project and is usable by the caller.
    alreadyConnected: boolean;
    // The org has a Lightdash GitHub App installation. When false and no mode
    // is available, the UI nudges the user to install the App.
    hasGithubAppInstallation: boolean;
};
export type ApiAiMcpGithubAvailabilityResponse =
    ApiSuccess<AiMcpGithubAvailability>;

export type ApiAiAgentThreadSummaryListResponse = {
    status: 'ok';
    results: AiAgentThreadSummary[];
};

export type ApiAiAgentThreadLiveStatusesResponse = {
    status: 'ok';
    results: {
        statuses: AiAgentThreadLiveStatus[];
        generatedAt: string;
    };
};

export type AiAgentThreadFilters = {
    agentUuid?: string;
    createdFrom?: AiThreadCreatedFrom;
    search?: string;
};

export type AiAgentProjectThreadSummary<
    TUser extends AiAgentUser = AiAgentUser,
> = AiAgentThreadSummary<TUser> & {
    agentName: string;
    agentImageUrl: string | null;
};

export type ApiAiAgentProjectThreadSummaryListResponse = ApiSuccess<
    KnexPaginatedData<AiAgentProjectThreadSummary[]>
>;

export type ApiAiAgentThreadResponse = {
    status: 'ok';
    results: AiAgentThread;
};

/**
 * Overview of the writeback PR a thread is associated with — either the PR the
 * agent opened in this thread, or the PR a remediation verification thread is
 * verifying. Live GitHub fields (state, counts) are null when the fetch fails;
 * `summary` falls back to the PR title when no stored summary exists.
 */
export type AiAgentThreadPullRequest = {
    prUrl: string;
    repo: string | null;
    prNumber: number | null;
    title: string | null;
    summary: string | null;
    state: 'open' | 'merged' | 'closed' | null;
    additions: number | null;
    deletions: number | null;
    changedFiles: number | null;
    commitSha: string | null;
};

export type ApiAiAgentThreadPullRequestResponse =
    ApiSuccess<AiAgentThreadPullRequest | null>;

/**
 * One pull request a chat thread has opened with the coding agent (a
 * "workstream" — one sandbox + one PR). A thread can hold several, across one or
 * more repos. `state` is resolved live from the git host where possible (null
 * when it couldn't be fetched, e.g. GitLab or a transient error).
 */
export type AiAgentThreadWorkstream = {
    prUrl: string;
    repository: string;
    prNumber: number;
    title: string | null;
    summary: string | null;
    state: 'open' | 'merged' | 'closed' | null;
};

export type ApiAiAgentThreadWorkstreamsResponse = ApiSuccess<
    AiAgentThreadWorkstream[]
>;

export const AI_THREAD_CONTEXT_MAX_LENGTH = 10_000;

export const AI_THREAD_METADATA_MAX_KEYS = 20;
export const AI_THREAD_METADATA_KEY_MAX_LENGTH = 255;
export const AI_THREAD_METADATA_VALUE_MAX_LENGTH = 4_000;

export type ApiAiAgentThreadCreateRequest = {
    /** First message. Optional when `binding` or `threadContext` is set; the thread then starts empty. */
    prompt?: string;
    context?: AiPromptContextInput;
    /** Model and reasoning settings for the first prompt. The thread keeps its first recorded configuration. */
    modelConfig?: AiAgentModelConfig;
    originatingInstallationUuid?: string;
    /** Internal feature-speed battle; accepted only behind battle mode. */
    battleProfile?: AiAgentBattleProfile;
    /** Binds the thread to this resource. Cannot be changed after creation. */
    binding?: AiThreadBinding;
    /** Initial context for the agent, up to 10,000 characters. Cannot be changed after creation. */
    threadContext?: string;
    /**
     * Labels saved on the thread, such as an end user id or environment. At most 20 keys,
     * keys up to 255 characters, values up to 4,000 characters. Cannot be changed after creation.
     */
    metadata?: AiThreadMetadata;
    /** Starts a Semantic Studio thread, whose agent drafts model changes for the person to apply. Only the app may set it. */
    createdFrom?: Extract<AiThreadCreatedFrom, 'semantic_studio'>;
};

export type ApiAiAgentThreadCreateResponse = ApiSuccess<AiAgentThreadSummary>;

export type ApiAiAgentThreadMessageCreateRequest = {
    prompt: string;
    context?: AiPromptContextInput;
    /** Must match the thread's recorded model and reasoning settings, otherwise returns HTTP 400. Omit to reuse them; start a new thread to change them. If no configuration is recorded yet, selects it for this prompt. */
    modelConfig?: AiAgentModelConfig;
    originatingInstallationUuid?: string;
    /**
     * Inject the prompt as a hidden turn — the agent responds to it, but the UI
     * does not render the user bubble. Used by the post-merge content-migration
     * prompt sent from the writeback PR card.
     */
    hidden?: boolean;
};

export type ApiAiAgentSqlApprovalRequest = {
    decision: 'approved' | 'rejected';
};

export type ApiAiAgentPageToolResultRequest = {
    status: 'success' | 'error';
    error: string | null;
    page: { path: string; title: string; outline: string | null } | null;
};

export type ApiAiAgentThreadStreamRequest = {
    /**
     * True when the client that streams this turn can carry out page tool
     * calls in the user's tab and report their results.
     */
    enablePageTools?: boolean;
    /**
     * Per-thread toggle that decides whether the agent gets access to the
     * runSql / listWarehouseTables / describeWarehouseTable tools for this
     * stream. Frontend tracks the toggle in its slice; passed in on every
     * stream call. Falls back to the agent-level default when omitted.
     */
    enableSqlMode?: boolean;
    /**
     * Per-user Fast mode opt-out. `false` turns fast decisions off for this
     * stream; it can never turn them on past the org feature flag.
     */
    enableFastDecisions?: boolean;
    /**
     * Skips the SQL human-approval gate for this stream. Used by the review
     * remediation workspace so Continue PR turns run frictionlessly. Defaults
     * to false; the agent-level `enableSqlAutoApproval` setting also skips the gate.
     */
    autoApproveSql?: boolean;
    /**
     * Tool names hinted by the user when they composed the message (via
     * suggestion chips that carry a tool id). agentV2 appends a soft hint
     * to the user message before sending it to the LLM. Transient — never
     * persisted.
     */
    toolHints?: string[];
};

export type ApiAiAgentSqlApprovalResponse = ApiSuccess<{
    decision: 'approved' | 'rejected';
}>;

export type ApiAiAgentThreadMessageInterruptResponse = ApiSuccess<{
    interrupted: true;
}>;

export type ApiAiAgentThreadMessageSteerResponse = ApiSuccess<{
    steer: AiPromptSteer;
}>;

export type ApiCreateAiAgentThreadMessageSteer = {
    message: string;
};

export type ApiAiAgentThreadMessageCreateResponse = ApiSuccess<
    AiAgentMessageUser<AiAgentUser>
>;

export type ApiAiAgentThreadDataAppRestoreRequest = {
    appUuid: UUID;
    version: number;
};

export type ApiAiAgentThreadDataAppRestoreResponse = ApiSuccess<{
    appUuid: string;
    version: number;
    restoredFromVersion: number;
    promptUuid: string;
}>;

export type ApiAiAgentStartThreadResponse = {
    status: 'ok';
    results: {
        jobId: string;
        threadUuid: string;
    };
};

export type ApiAiAgentThreadGenerateResponse = {
    status: 'ok';
    results: {
        response: string;
    };
};

export type ApiAiAgentThreadGenerateTitleResponse = {
    status: 'ok';
    results: {
        title: string;
    };
};

export const AI_AGENT_THREAD_TITLE_MAX_LENGTH = 200;

export type ApiAiAgentThreadUpdateRequest = {
    title: string;
};

export type ApiAiAgentThreadMessageViz = {
    type: AiResultType;
    metricQuery: AiMetricQuery;
    chartOptions?: object;
    results: {
        rows: Record<string, AnyType>[];
        cacheMetadata: CacheMetadata;
        fields: ItemsMap;
    };
};

export type ApiAiAgentThreadMessageVizResponse = {
    status: 'ok';
    results: ApiAiAgentThreadMessageViz;
};

export type AiVizMetadata = {
    title: string | null;
    description: string | null;
};

export type ApiAiAgentThreadMessageVizQuery = {
    source: 'semantic';
    type: AiResultType;
    query: ApiExecuteAsyncMetricQueryResults;
    /** The executed merge, so clients need not re-derive it from tool args. */
    mergeQuery: MetricSourcedMergeQuery | null;
    metadata: AiVizMetadata;
};

export type ApiAiAgentThreadMessageVizQueryResponse = {
    status: 'ok';
    results: ApiAiAgentThreadMessageVizQuery;
};

export type ApiAiAgentSqlArtifactVizQuery = {
    source: 'sql';
    type: AiResultType.TABLE_RESULT;
    query: ApiExecuteAsyncSqlQueryResults;
    sql: string;
    limit: number;
    metadata: AiVizMetadata;
};

/** One run of a composer artifact's pipeline: every node's result from that run. */
export type ApiAiAgentComposerArtifactVizQuery = {
    source: 'composer';
    terminalNodeId: QueryNodeId;
    nodeQueryUuids: Record<QueryNodeId, string>;
    metadata: AiVizMetadata;
    /** v2 series split only: the pivot stage run over the terminal node; null without one. */
    chartStage: ApiAiAgentComposerArtifactChartStage | null;
};

export type ApiAiAgentComposerArtifactVizQueryResponse = {
    status: 'ok';
    results: ApiAiAgentComposerArtifactVizQuery;
};

export type ApiAiAgentComposerArtifactChartStage =
    | { status: 'ok'; queryUuid: string }
    | { status: 'error'; message: string };

export type ApiAiAgentArtifactVizQuery =
    | ApiAiAgentThreadMessageVizQuery
    | ApiAiAgentSqlArtifactVizQuery
    | ApiAiAgentComposerArtifactVizQuery;

export const isAiAgentSemanticArtifactVizQuery = (
    query: ApiAiAgentArtifactVizQuery,
): query is ApiAiAgentThreadMessageVizQuery => query.source === 'semantic';

export const isAiAgentSqlArtifactVizQuery = (
    query: ApiAiAgentArtifactVizQuery,
): query is ApiAiAgentSqlArtifactVizQuery => query.source === 'sql';

export const isAiAgentComposerArtifactVizQuery = (
    query: ApiAiAgentArtifactVizQuery,
): query is ApiAiAgentComposerArtifactVizQuery => query.source === 'composer';

export type ApiAiAgentArtifactVizQueryResponse = {
    status: 'ok';
    results: ApiAiAgentArtifactVizQuery;
};

export type AiAgentUserPreferences = {
    defaultAgentUuid: AiAgent['uuid'];
};

export type ApiGetUserAgentPreferencesResponse =
    | ApiSuccess<AiAgentUserPreferences>
    | ApiSuccessEmpty;

export type ApiUpdateUserAgentPreferences = AiAgentUserPreferences;

export type ApiUpdateUserAgentPreferencesResponse = ApiSuccessEmpty;

// TSOA does not support template literal types in API response models.
// Runtime validation still enforces the `mcp_` prefix via isAiAgentMcpToolName.
export type AiAgentMcpToolName = string;
export type AiAgentToolType = 'built-in' | 'mcp';
export type AiAgentToolName = ToolName | AiAgentMcpToolName;

export type AiAgentToolCallMcpServer = Pick<
    AiMcpServer,
    'uuid' | 'name' | 'iconUrl'
>;

export const isAiAgentMcpToolName = (
    toolName: string,
): toolName is AiAgentMcpToolName => toolName.startsWith('mcp_');

export const isAiAgentToolName = (
    toolName: string,
): toolName is AiAgentToolName =>
    ToolNameSchema.safeParse(toolName).success ||
    isAiAgentMcpToolName(toolName);

type AiAgentBaseToolCall = {
    uuid: string;
    promptUuid: string;
    toolCallId: string;
    parentToolCallId: string | null;
    createdAt: Date;
    toolArgs: object;
};

export type AiAgentToolCall = AiAgentBaseToolCall &
    (
        | {
              toolType: 'built-in';
              // TODO: tsoa does not support zod infer schemas - https://github.com/lukeautry/tsoa/issues/1256
              toolName: string;
          }
        | {
              toolType: 'mcp';
              toolName: AiAgentMcpToolName;
              mcpServer: AiAgentToolCallMcpServer | null;
          }
    );

type AiAgentBaseToolResult = {
    uuid: string;
    promptUuid: string;
    result: string;
    createdAt: Date;
    toolCallId: string;
};

export type AiAgentToolResult = AiAgentBaseToolResult &
    (
        | {
              toolType: 'built-in';
              toolName: Exclude<ToolName, never>;
              metadata: AgentToolOutput['metadata'];
          }
        | {
              toolType: 'mcp';
              toolName: AiAgentMcpToolName;
              metadata: Record<string, unknown> | null;
          }
    );

export type AiAgentReasoning = {
    uuid: string;
    promptUuid: string;
    reasoningId: string;
    text: string;
    createdAt: Date;
};

export type AiAgentExploreAccessSummary = {
    exploreName: string;
    joinedTables: string[];
    dimensions: string[];
    metrics: string[];
};

export type ApiAiAgentExploreAccessSummaryResponse = ApiSuccess<
    AiAgentExploreAccessSummary[]
>;

export type AiSqlChartArtifactConfig = {
    source: 'sql';
    sql: string;
    limit: number;
};

export type AiLegacySemanticChartArtifactConfig = ToolRunQueryArgs;

export type AiSemanticChartArtifactConfig = {
    source: 'semantic';
    config: PersistedRunQueryPayload;
    /** Schema-validated portable snapshot used by export and PR workflows. */
    contentAsCode?: unknown;
};

export type AiMergeChartArtifactConfig = {
    source: 'merge';
    schemaVersion: 1;
    config: PersistedMergeRunQueryPayload;
    contentAsCode?: unknown;
};

// Custom chart type answer envelope: the persisted query payload keeps the
// slug chartConfig intact, while the server-derived dataAppVizUuid sits beside
// it.
export type AiCustomChartTypeChartArtifactConfig = {
    source: 'customChartType';
    schemaVersion: 1;
    dataAppVizUuid: string;
    /** Omitted by artifacts created before custom chart type pins existed. */
    dataAppVizVersion?: number;
    config: PersistedRunQueryPayload;
    contentAsCode?: unknown;
};

export type AiChartArtifactConfig =
    | AiSemanticChartArtifactConfig
    | AiMergeChartArtifactConfig
    | AiCustomChartTypeChartArtifactConfig
    | AiSqlChartArtifactConfig
    | AiComposerChartArtifactConfig;

export type AiArtifact = {
    artifactUuid: string;
    threadUuid: string;
    promptUuid: string | null;
    artifactType: 'chart' | 'dashboard';
    savedQueryUuid: string | null;
    savedSqlUuid: string | null;
    savedDashboardUuid: string | null;
    /** Null when unsaved or the composer chart was deleted. */
    savedComposerChartUuid: string | null;
    savedComposerChartDashboardUuid: string | null;
    savedComposerChartSlug: string | null;
    createdAt: Date;
    versionNumber: number;
    versionUuid: string;
    title: string | null;
    description: string | null;
    chartConfig: AiChartArtifactConfig | null;
    dashboardConfig: ToolDashboardV2Args | null;
    versionCreatedAt: Date;
};

export const isAiSqlChartArtifactConfig = (
    config: unknown,
): config is AiSqlChartArtifactConfig =>
    typeof config === 'object' &&
    config !== null &&
    'source' in config &&
    config.source === 'sql' &&
    'sql' in config &&
    typeof config.sql === 'string' &&
    'limit' in config &&
    typeof config.limit === 'number';

export const isAiMergeChartArtifactConfig = (
    config: unknown,
): config is AiMergeChartArtifactConfig =>
    typeof config === 'object' &&
    config !== null &&
    'source' in config &&
    config.source === 'merge' &&
    'schemaVersion' in config &&
    config.schemaVersion === 1 &&
    'config' in config &&
    typeof config.config === 'object' &&
    config.config !== null;

export type AiArtifactTSOACompat = Omit<
    AiArtifact,
    'chartConfig' | 'dashboardConfig'
> & {
    chartConfig: Record<string, unknown> | null;
    dashboardConfig: Record<string, unknown> | null;
};

export type ApiAiAgentArtifactResponse = ApiSuccess<AiArtifact>;
export type ApiAiAgentArtifactResponseTSOACompat =
    ApiSuccess<AiArtifactTSOACompat>;

/** Body of the composer artifact version viz config update; the terminal node's config. */
export type ApiUpdateComposerVizConfigRequest = {
    vizConfig: AllVizChartConfig;
};

/** Rows and a visualize-tool viz config to draw as the Slack chart image; vizConfig is parsed server-side. */
export type ApiAiAgentVisualizeSlackPreviewRequest = {
    title: string;
    columns: ResultColumn[];
    rows: Record<string, unknown>[];
    vizConfig: Record<string, unknown>;
};

/** Dev-only harness: posts a visualize chart to Slack, native or as an image. */
export type ApiAiAgentVisualizeSlackSendRequest =
    ApiAiAgentVisualizeSlackPreviewRequest & {
        channel: string;
        threadTs: string | null;
        /** auto applies the native chart rules; native and image force a route. */
        route: 'auto' | SlackNativeChartRoute['route'];
    };

export type ApiAiAgentVisualizeSlackSendResponse = {
    status: 'ok';
    results: {
        route: SlackNativeChartRoute['route'];
        /** Why the chart is not native; null when it is. */
        reason: SlackNativeChartImageReason | null;
        /** Empty when nothing was posted. */
        blocks: Record<string, unknown>[];
        ts: string | null;
        permalink: string | null;
    };
};

export type AiAgentEvaluationPrompt = {
    evalPromptUuid: string;
    createdAt: Date;
} & (
    | {
          type: 'string';
          prompt: string;
          expectedResponse: string | null;
      }
    | {
          type: 'thread';
          promptUuid: string;
          threadUuid: string;
          expectedResponse: string | null;
      }
);

export type AiAgentEvaluation = {
    evalUuid: string;
    agentUuid: string;
    title: string;
    description: string | null;
    createdAt: Date;
    updatedAt: Date;
    prompts: AiAgentEvaluationPrompt[];
};

export type AiAgentEvaluationSummary = Pick<
    AiAgentEvaluation,
    | 'evalUuid'
    | 'agentUuid'
    | 'title'
    | 'description'
    | 'createdAt'
    | 'updatedAt'
>;

export type AiAgentEvaluationRunSummary = {
    runUuid: string;
    evalUuid: string;
    status: 'pending' | 'running' | 'completed' | 'failed';
    completedAt: Date | null;
    createdAt: Date;
    passedAssessments: number;
    failedAssessments: number;
};

export type AiAgentEvaluationRun = AiAgentEvaluationRunSummary & {
    results: AiAgentEvaluationRunResult[];
};

export type AiAgentEvaluationRunResult = {
    resultUuid: string;
    evalPromptUuid: string | null;
    threadUuid: string | null;
    status: 'pending' | 'running' | 'completed' | 'assessing' | 'failed';
    errorMessage: string | null;
    completedAt: Date | null;
    createdAt: Date;
    assessment: AiEvalRunResultAssessment | null;
    prompt: string | null;
    expectedResponse: string | null;
};

/**
 * Represents a prompt for evaluation that can be either:
 * - An object with a prompt string for new prompts
 * - An object referencing an existing prompt and thread by their UUIDs
 */
export type CreateEvaluationPrompt =
    | { prompt: string; expectedResponse: string | null }
    | {
          promptUuid: string;
          threadUuid: string;
          expectedResponse: string | null;
      };

/**
 * Type guard to check if a CreateEvaluationPrompt is a string prompt
 */
export const isStringPrompt = (
    prompt: CreateEvaluationPrompt,
): prompt is { prompt: string; expectedResponse: string | null } =>
    'prompt' in prompt;

/**
 * Type guard to check if a CreateEvaluationPrompt is a thread reference
 */
export const isThreadPrompt = (
    prompt: CreateEvaluationPrompt,
): prompt is {
    promptUuid: string;
    threadUuid: string;
    expectedResponse: string | null;
} => 'promptUuid' in prompt && 'threadUuid' in prompt;

export type ApiCreateEvaluationRequest = {
    title: string;
    description?: string;
    prompts: CreateEvaluationPrompt[];
};

export type ApiUpdateEvaluationRequest = {
    title?: string;
    description?: string;
    prompts?: CreateEvaluationPrompt[];
};

export type ApiAppendEvaluationRequest = {
    prompts: CreateEvaluationPrompt[];
};

// API Response types
export type ApiAiAgentEvaluationSummaryListResponse = ApiSuccess<
    AiAgentEvaluationSummary[]
>;
export type ApiAiAgentEvaluationResponse = ApiSuccess<AiAgentEvaluation>;
export type ApiAiAgentEvaluationRunResponse =
    ApiSuccess<AiAgentEvaluationRunSummary>;
export type ApiAiAgentEvaluationRunSummaryListResponse = ApiSuccess<
    KnexPaginatedData<{
        runs: AiAgentEvaluationRunSummary[];
    }>
>;
export type ApiAiAgentEvaluationRunResultsResponse =
    ApiSuccess<AiAgentEvaluationRun>;

export type ApiCreateEvaluationResponse = ApiSuccess<
    Pick<AiAgentEvaluation, 'evalUuid'>
>;
export type ApiUpdateEvaluationResponse = ApiSuccess<AiAgentEvaluation>;

export type ApiCloneThreadResponse = ApiSuccess<AiAgentThreadSummary>;

export type ApiCreateAiAgentThreadShareRequest = Record<string, never>;
export type ApiAiAgentThreadShareResponse = ApiSuccess<AiAgentThreadShare>;
export type ApiCloneAiAgentThreadShareResponse =
    ApiSuccess<AiAgentThreadSummary>;

export type ApiAppendInstructionRequest = {
    instruction: string;
};

export type ApiAppendInstructionResponse = ApiSuccess<{
    updatedInstruction: string;
}>;

export type AgentSummaryContext = {
    uuid: string;
    projectUuid: string;
    name: string;
    description: string | null;
    explores: string[];
    instruction: string | null;
};

export type AiAgentWithContext = AiAgentSummary & {
    context: AgentSummaryContext;
};

export type AiModelOption = {
    name: string;
    modelId: string;
    displayName: string;
    description: string;
    provider: string;
    groupLabel?: string;
    default: boolean;
    supportsReasoning: boolean;
    deprecated: boolean;
    /** Current same-provider model that replaces a deprecated one; null unless it is in this list */
    supersededBy: string | null;
};

export type ApiAiAgentModelOptionsResponse = ApiSuccess<AiModelOption[]>;
