import { Ability } from '@casl/ability';
import {
    AGENT_CLIENT_IDS,
    AgentActorSurface,
    buildAgentIdentityClaim,
    ForbiddenError,
    QueryExecutionContext,
    QueryHistoryStatus,
    QuerySourceType,
    WarehouseTypes,
    type AiAgent,
    type AiArtifact,
    type PossibleAbilities,
    type QueryHistory,
    type RegisteredAccount,
    type SessionUser,
    type SlackPrompt,
} from '@lightdash/common';
import { Readable } from 'node:stream';
import {
    fromApiKey,
    fromOauth,
    fromSession,
} from '../../../auth/account/account';
import { defaultSessionUser } from '../../../auth/account/account.mock';
import { lightdashConfigMock } from '../../../config/lightdashConfig.mock';
import Logger from '../../../logging/logger';
import {
    agentExecutionContext,
    createAgentExecutionContext,
} from '../../../services/AiAccessService/agentExecutionContext';
import { AiAccessService } from '../../../services/AiAccessService/AiAccessService';
import { aiServiceAccountPlanMock } from '../../../services/AiAccessService/AiAccessService.mock';
import { AsyncQueryService } from '../../../services/AsyncQueryService/AsyncQueryService';
import { WarehouseClientFactory } from '../../../services/WarehouseClientFactory/WarehouseClientFactory';
import { getResultEntitlementFingerprint } from '../../../utils/queryResultProducer';
import { withWarehouseCredentialVersion } from '../../../utils/warehouseCredentialVersion';
import { type SlackArtifactRenderInput } from '../../database/entities/aiSlackArtifactDeliveries';
import { AiAgentService } from './AiAgentService';

const setup = ({ personReadAccess = false } = {}) => {
    let agentResultReadAccess: AiAgentService | null = null;
    const ability = new Ability<PossibleAbilities>([
        { action: 'manage', subject: 'all' },
    ]);
    const user: SessionUser = {
        ...defaultSessionUser,
        userUuid: 'user',
        organizationUuid: 'org',
        ability,
        abilityRules: ability.rules,
    };
    const project = { projectUuid: 'project', organizationUuid: 'org' };
    const controls = { userAttributes: {}, intrinsicUserAttributes: {} };
    const claim = buildAgentIdentityClaim({
        subject: { type: 'user', uuid: user.userUuid },
        surface: AgentActorSurface.SLACK_AGENT,
        clientId: 'installed-app',
        agentUuid: 'agent',
    });
    const credentials = withWarehouseCredentialVersion(
        {
            type: WarehouseTypes.POSTGRES,
            host: 'dummy',
            port: 5432,
            user: 'person',
            password: 'dummy',
            schema: 'public',
            dbname: 'dummy',
        },
        'shared-generation',
    );
    const plan = {
        ...aiServiceAccountPlanMock,
        audit: {
            ...aiServiceAccountPlanMock.audit,
            personUuid: user.userUuid,
            userUuid: user.userUuid,
        },
    };
    const producer = WarehouseClientFactory.getResultProducer(
        {
            warehouseCredentials: plan.credentials,
            aiPlan: plan,
            warehouseConnectionUuid: null,
        },
        user.userUuid,
        claim,
        getResultEntitlementFingerprint(controls),
        'session',
    );
    const history = {
        queryUuid: 'execution',
        projectUuid: 'project',
        organizationUuid: 'org',
        context: QueryExecutionContext.AI,
        status: QueryHistoryStatus.READY,
        createdByUserUuid: user.userUuid,
        createdByAccount: null,
        metricQuery: {
            exploreName: 'orders',
            dimensions: [],
            metrics: [],
            filters: {},
            sorts: [],
            limit: 10,
            tableCalculations: [],
        },
        requestParameters: {
            sql: 'select 1',
            resultProducer: producer,
            aiSignInCredentialUuid: plan.identityUuid,
        },
        agentIdentity: claim,
        resultsFileName: 'original.jsonl',
        totalRowCount: 2,
        resultsExpiresAt: new Date(Date.now() + 60_000),
        fields: {},
        columns: [],
        usedParameters: {},
        defaultPageSize: 1,
    } as unknown as QueryHistory;
    const flags = { enabled: true };
    const projectModel = {
        getSummary: vi.fn(async () => project),
        getWarehouseCredentialsForBinding: vi.fn(async () => credentials),
    };
    const histories: Record<string, QueryHistory> = {};
    const queryHistoryModel = {
        get: vi.fn(
            async (queryUuid: string) => histories[queryUuid] ?? history,
        ),
        getDuckdbExecution: vi.fn(async () => null),
        recordResultArtifact: vi.fn(
            async (
                queryUuid: string,
                _projectUuid: string,
                _accountId: string,
                binding: NonNullable<
                    QueryHistory['requestParameters']['resultArtifact']
                >,
            ) => {
                (
                    histories[queryUuid] ?? history
                ).requestParameters.resultArtifact = binding;
            },
        ),
    };
    const otherUser: SessionUser = { ...user, userUuid: 'other-user' };
    const userModel = {
        findSessionUserAndOrgByUuid: vi.fn(async (userUuid: string) =>
            userUuid === otherUser.userUuid ? otherUser : user,
        ),
    };
    const factory = {
        resolveWarehouseCredentials: vi.fn(async () => ({
            warehouseCredentials: credentials,
            aiPlan: null,
            warehouseConnectionUuid: null,
        })),
    };
    const config = {
        ...lightdashConfigMock,
        ai: {
            ...lightdashConfigMock.ai,
            agentResultIdentityCheckEnabled: true,
        },
    };
    const access = new AiAccessService({
        getAgentResultReadAccess: () => agentResultReadAccess,
        lightdashConfig: config,
        featureFlagModel: { get: async () => flags },
        projectModel,
        queryHistoryModel,
        getWarehouseClientFactory: () => factory,
    } as unknown as ConstructorParameters<typeof AiAccessService>[0]);
    const resolvePlan = vi
        .spyOn(
            access as unknown as {
                resolveEnabledPlan: AiAccessService['resolveEnabledPlan'];
            },
            'resolveEnabledPlan',
        )
        .mockResolvedValue(plan);
    const getDownloadStream = vi.fn(async () => Readable.from(['{}\n{}\n']));
    const asyncService: AsyncQueryService = Object.assign(
        Object.create(AsyncQueryService.prototype),
        {
            lightdashConfig: config,
            logger: Logger,
            projectModel,
            queryHistoryModel,
            userModel,
            warehouseClientFactory: factory,
            aiAccessService: access,
            resultsStorageClient: { isEnabled: true, getDownloadStream },
            analytics: { trackAccount: vi.fn() },
            getUserAttributes: vi.fn(async () => controls),
            assertAnalyticsProjectAccess: vi.fn(),
        },
    );
    const input: SlackArtifactRenderInput = {
        source: 'runQuery',
        queryUuid: 'execution',
        artifactUuid: 'artifact',
        versionUuid: 'version',
        rowLimit: 2,
        queryTool: { queryConfig: { exploreName: 'orders' } },
    } as SlackArtifactRenderInput;
    const artifact = {
        artifactUuid: input.artifactUuid,
        versionUuid: input.versionUuid,
        promptUuid: 'prompt',
        threadUuid: 'thread',
        chartConfig: { source: 'customChartType' },
    } as AiArtifact;
    const prompt = {
        promptUuid: 'prompt',
        agentUuid: 'agent',
        projectUuid: 'project',
        organizationUuid: 'org',
        threadUuid: 'thread',
        createdByUserUuid: user.userUuid,
        response: 'Answer',
        errorMessage: null,
        slackChannelId: 'channel',
        slackUserId: 'slack-user',
    } as SlackPrompt;
    const thread = { user: { uuid: user.userUuid } };
    const agent = {
        uuid: 'agent',
        projectUuid: 'project',
        organizationUuid: 'org',
        enableDataAccess: true,
        tags: [],
    } as unknown as AiAgent;
    const delivery = {
        finished_at: null as Date | null,
        render_inputs: { version: input },
    };
    const querySourceService = {
        submitQueries: vi.fn<
            () => Promise<{
                queries: {
                    nodeId: string;
                    sourceType: QuerySourceType;
                    queryUuid: string;
                    cacheHit: boolean;
                }[];
            }>
        >(),
    };
    const service = new AiAgentService({
        projectModel: { getSummaries: vi.fn().mockResolvedValue([]) },
        projectService: {
            canAccessAnalyticsProject: vi.fn().mockResolvedValue(true),
        },
        lightdashConfig: config,
        featureFlagService: { get: async () => flags },
        aiAgentModel: {
            findSlackChannelServiceAccount: vi.fn().mockResolvedValue(null),
            getAgent: vi.fn(async () => agent),
            getArtifact: vi.fn(async () => artifact),
            findThread: vi.fn(async () => ({
                organizationUuid: 'org',
                projectUuid: 'project',
                agentUuid: 'agent',
            })),
            getThread: vi.fn(async () => thread),
            slackArtifactDeliveries: { get: vi.fn(async () => delivery) },
            findSlackPrompt: vi.fn(async () => prompt),
            findWebAppPrompt: vi.fn(async () => ({ ...prompt })),
            hasAiPromptInterrupt: vi.fn(async () => false),
        },
        slackAuthenticationModel: {
            getInstallationFromOrganizationUuid: vi.fn(async () => ({
                aiAgentsEnabled: true,
                aiLinksOnly: false,
            })),
            getRawInstallationFromOrganizationUuid: vi.fn(async () => ({
                appId: 'installed-app',
                bot: { userId: 'bot' },
            })),
        },
        slackClient: { getWebClient: vi.fn(async () => ({})) },
        analytics: { track: vi.fn() },
        fileStorageClient: { isEnabled: () => true },
        userModel,
        asyncQueryService: asyncService,
        querySourceService,
    } as unknown as ConstructorParameters<typeof AiAgentService>[0]);
    if (personReadAccess) agentResultReadAccess = service;
    vi.spyOn(service, 'getAgent').mockImplementation(async () => agent);
    vi.spyOn(
        service as unknown as {
            getIsCopilotEnabled: AiAgentService['getIsCopilotEnabled'];
        },
        'getIsCopilotEnabled',
    ).mockResolvedValue(true);
    vi.spyOn(
        service as unknown as {
            getDecisionClient: AiAgentService['getDecisionClient'];
        },
        'getDecisionClient',
    ).mockResolvedValue({} as never);
    vi.spyOn(
        service as unknown as { getExplore: AiAgentService['getExplore'] },
        'getExplore',
    ).mockResolvedValue({} as never);
    const options = {
        projectUuid: 'project',
        agentUuid: 'agent',
        artifactUuid: 'artifact',
        versionUuid: 'version',
        queryUuid: 'execution',
        page: 1,
        pageSize: 1,
        cached: true,
    };
    return {
        service,
        asyncService,
        querySourceService,
        histories,
        user,
        otherUser,
        history,
        producer,
        claim,
        input,
        delivery,
        artifact,
        prompt,
        thread,
        agent,
        flags,
        config,
        options,
        getDownloadStream,
        resolvePlan,
    };
};

afterEach(() => vi.restoreAllMocks());

describe('artifact result identity boundaries', () => {
    it('round 16 artifact readers retain the trusted PAT sign-in method', async () => {
        const { service, user, options, getDownloadStream } = setup();
        await expect(
            Reflect.apply(service.getArtifactQueryResults, service, [
                user,
                options,
                fromApiKey(user, 'test-pat'),
            ]),
        ).rejects.toBeInstanceOf(ForbiddenError);
        expect(getDownloadStream).not.toHaveBeenCalled();
    });
    it('reads cached Slack metadata and every row page as the validated agent without an ambient scope', async () => {
        const {
            service,
            asyncService,
            user,
            options,
            getDownloadStream,
            resolvePlan,
        } = setup();
        expect(agentExecutionContext.getStore()).toBeUndefined();
        const viz = await service.getArtifactVizQuery(user, {
            ...options,
            cachedQueryUuid: options.queryUuid,
        });
        expect(viz).toMatchObject({ query: { queryUuid: 'execution' } });
        expect(getDownloadStream).not.toHaveBeenCalled();
        const firstPage = await service.getArtifactQueryResults(user, options);
        const secondPage = await service.getArtifactQueryResults(user, {
            ...options,
            page: 2,
        });
        expect(firstPage).toMatchObject({
            status: QueryHistoryStatus.READY,
            queryUuid: 'execution',
            page: 1,
            rows: [{}],
        });
        expect(secondPage).toMatchObject({
            status: QueryHistoryStatus.READY,
            queryUuid: 'execution',
            page: 2,
            rows: [{}],
        });
        expect(getDownloadStream).toHaveBeenCalledTimes(2);
        expect(resolvePlan).toHaveBeenCalled();
        getDownloadStream.mockClear();
        await expect(
            asyncService.getAsyncQueryResults({
                account: fromSession(user),
                projectUuid: 'project',
                queryUuid: 'execution',
            }),
        ).rejects.toThrow(
            'An AI agent produced these results. Run the query again to see them with your own access.',
        );
        expect(getDownloadStream).not.toHaveBeenCalled();
    });

    it.each(['agent', 'surface', 'client', 'missing-producer'] as const)(
        'refuses a different %s before row storage',
        async (mismatch) => {
            const {
                service,
                user,
                options,
                producer,
                claim,
                history,
                getDownloadStream,
            } = setup();
            producer.agentIdentity = {
                ...claim,
                act: {
                    ...claim.act,
                    agent_uuid:
                        mismatch === 'agent'
                            ? 'another-agent'
                            : claim.act.agent_uuid,
                    surface:
                        mismatch === 'surface'
                            ? AgentActorSurface.IN_APP_AGENT
                            : claim.act.surface,
                    client_id:
                        mismatch === 'client'
                            ? 'another-app'
                            : claim.act.client_id,
                },
            };
            if (mismatch === 'missing-producer')
                history.requestParameters = { sql: 'select 1' };
            const message =
                mismatch === 'missing-producer'
                    ? 'These results are not compatible with your current access. Run the query again.'
                    : 'A different agent produced these results. Run the query again through this agent.';
            await expect(
                service.getArtifactVizQuery(user, {
                    ...options,
                    cachedQueryUuid: options.queryUuid,
                }),
            ).rejects.toThrow(message);
            await expect(
                service.getArtifactQueryResults(user, options),
            ).rejects.toThrow(message);
            expect(getDownloadStream).not.toHaveBeenCalled();
        },
    );

    it.each([
        'query',
        'artifact',
        'version',
        'creator',
        'agent',
        'thread',
        'project',
        'finished',
    ] as const)(
        'revalidates a changed delivery %s binding between row pages',
        async (binding) => {
            const {
                service,
                user,
                options,
                input,
                prompt,
                delivery,
                getDownloadStream,
            } = setup();
            await service.getArtifactQueryResults(user, options);
            getDownloadStream.mockClear();
            if (binding === 'query') input.queryUuid = 'other-query';
            if (binding === 'artifact') input.artifactUuid = 'other-artifact';
            if (binding === 'version') input.versionUuid = 'other-version';
            if (binding === 'creator') prompt.createdByUserUuid = 'other-user';
            if (binding === 'agent') prompt.agentUuid = 'other-agent';
            if (binding === 'thread') prompt.threadUuid = 'other-thread';
            if (binding === 'project') prompt.projectUuid = 'other-project';
            if (binding === 'finished') delivery.finished_at = new Date();
            await expect(
                service.getArtifactQueryResults(user, { ...options, page: 2 }),
            ).rejects.toThrow(ForbiddenError);
            expect(getDownloadStream).not.toHaveBeenCalled();
        },
    );

    it('binds every node of an owner composer run to the artifact and reads each node through the artifact-bound path', async () => {
        const {
            service,
            querySourceService,
            histories,
            user,
            options,
            artifact,
            prompt,
            producer,
            history,
            getDownloadStream,
        } = setup();
        artifact.chartConfig = {
            source: 'composer',
            schemaVersion: 1,
            queries: [
                {
                    sourceType: QuerySourceType.SQL,
                    nodeId: 'source',
                    sql: 'select 1',
                },
                {
                    sourceType: QuerySourceType.DUCKDB,
                    nodeId: 'joined',
                    sql: 'select * from source',
                    references: ['source'],
                },
            ],
            terminalNodeId: 'joined',
            vizConfig: null,
        } as typeof artifact.chartConfig;
        delete (prompt as Partial<SlackPrompt>).slackUserId;
        const terminal = {
            ...history,
            queryUuid: 'terminal-execution',
            requestParameters: { ...history.requestParameters },
        } as QueryHistory;
        histories['terminal-execution'] = terminal;
        histories.unbound = {
            ...history,
            queryUuid: 'unbound',
            requestParameters: { ...history.requestParameters },
        } as QueryHistory;
        querySourceService.submitQueries.mockImplementation(async () => {
            const scope = agentExecutionContext.getStore();
            expect(scope?.agentUuid).toBe('agent');
            expect(scope?.surface).toBe(AgentActorSurface.IN_APP_AGENT);
            producer.agentIdentity = scope!.claim;
            history.agentIdentity = scope!.claim;
            terminal.agentIdentity = scope!.claim;
            return {
                queries: [
                    {
                        nodeId: 'source',
                        sourceType: QuerySourceType.SQL,
                        queryUuid: 'execution',
                        cacheHit: false,
                    },
                    {
                        nodeId: 'joined',
                        sourceType: QuerySourceType.DUCKDB,
                        queryUuid: 'terminal-execution',
                        cacheHit: false,
                    },
                ],
            };
        });

        await expect(
            service.getArtifactVizQuery(user, options),
        ).resolves.toMatchObject({
            source: 'composer',
            terminalNodeId: 'joined',
            nodeQueryUuids: {
                source: 'execution',
                joined: 'terminal-execution',
            },
        });
        expect(agentExecutionContext.getStore()).toBeUndefined();

        await expect(
            service.getArtifactQueryResults(user, {
                ...options,
                queryUuid: 'execution',
                cached: false,
            }),
        ).resolves.toMatchObject({
            status: QueryHistoryStatus.READY,
            rows: [{}],
        });
        await expect(
            service.getArtifactQueryResults(user, {
                ...options,
                queryUuid: 'terminal-execution',
                cached: false,
            }),
        ).resolves.toMatchObject({
            status: QueryHistoryStatus.READY,
            rows: [{}],
        });
        expect(getDownloadStream).toHaveBeenCalledTimes(2);
        getDownloadStream.mockClear();
        await expect(
            service.getArtifactQueryResults(user, {
                ...options,
                queryUuid: 'unbound',
                cached: false,
            }),
        ).rejects.toThrow(/Run the query again\.$/);
        await expect(
            service.getArtifactQueryResults(user, {
                ...options,
                queryUuid: 'execution',
                versionUuid: 'another-version',
                cached: false,
            }),
        ).rejects.toThrow(ForbiddenError);
        expect(getDownloadStream).not.toHaveBeenCalled();
    });

    it('runs a shared composer artifact as the person opening it', async () => {
        const {
            service,
            querySourceService,
            user,
            options,
            artifact,
            thread,
            producer,
            history,
        } = setup();
        artifact.chartConfig = {
            source: 'composer',
            schemaVersion: 1,
            queries: [
                {
                    sourceType: QuerySourceType.SQL,
                    nodeId: 'source',
                    sql: 'select 1',
                },
            ],
            terminalNodeId: 'source',
            vizConfig: null,
        } as typeof artifact.chartConfig;
        thread.user.uuid = 'another-owner';
        querySourceService.submitQueries.mockImplementation(async () => {
            expect(agentExecutionContext.getStore()).toBeUndefined();
            producer.agentIdentity = null;
            history.agentIdentity = null;
            return {
                queries: [
                    {
                        nodeId: 'source',
                        sourceType: QuerySourceType.SQL,
                        queryUuid: 'execution',
                        cacheHit: true,
                    },
                ],
            };
        });

        await expect(
            service.getArtifactVizQuery(user, options),
        ).resolves.toMatchObject({
            source: 'composer',
            nodeQueryUuids: { source: 'execution' },
        });
        expect(querySourceService.submitQueries).toHaveBeenCalledOnce();
        expect(history.requestParameters.resultArtifact).toEqual({
            agentUuid: 'agent',
            artifactUuid: 'artifact',
            versionUuid: 'version',
        });
    });

    it('keeps an agent admin viewing another conversation as a person reader', async () => {
        const { service, user, options, artifact, thread, getDownloadStream } =
            setup();
        artifact.chartConfig = {
            source: 'composer',
            schemaVersion: 1,
            queries: [],
            terminalNodeId: 'source',
            vizConfig: null,
        } as typeof artifact.chartConfig;
        thread.user.uuid = 'another-user';
        await expect(
            service.getArtifactQueryResults(user, {
                ...options,
                cached: false,
            }),
        ).rejects.toThrow(/Run the query again\.$/);
        expect(getDownloadStream).not.toHaveBeenCalled();
    });

    it('binds an owner rerun to the checked thread agent and ignores a forged request actor', async () => {
        const {
            service,
            asyncService,
            user,
            options,
            artifact,
            prompt,
            history,
            producer,
            getDownloadStream,
        } = setup();
        artifact.chartConfig = { source: 'sql', sql: 'select 1', limit: 2 };
        delete (prompt as Partial<SlackPrompt>).slackUserId;
        vi.spyOn(asyncService, 'executeAsyncSqlQuery').mockImplementation(
            async () => {
                const scope = agentExecutionContext.getStore();
                expect(scope?.agentUuid).toBe('agent');
                expect(scope?.surface).toBe(AgentActorSurface.IN_APP_AGENT);
                producer.agentIdentity = scope!.claim;
                history.agentIdentity = scope!.claim;
                return {
                    queryUuid: 'execution',
                    fields: {},
                    cacheMetadata: { cacheHit: false },
                } as never;
            },
        );
        await service.getArtifactVizQuery(user, {
            ...options,
            ...{ agentActor: { agentUuid: 'forged-request-agent' } },
        });
        expect(history.agentIdentity?.act.agent_uuid).toBe('agent');
        expect(producer.agentIdentity).toEqual(history.agentIdentity);
        expect(agentExecutionContext.getStore()).toBeUndefined();
        expect(history.requestParameters.resultArtifact).toEqual({
            agentUuid: 'agent',
            artifactUuid: 'artifact',
            versionUuid: 'version',
        });
        await expect(
            service.getArtifactQueryResults(user, {
                ...options,
                cached: false,
            }),
        ).resolves.toMatchObject({
            status: QueryHistoryStatus.READY,
            rows: [{}],
        });
        getDownloadStream.mockClear();
        const binding = history.requestParameters.resultArtifact!;
        history.requestParameters.resultArtifact = undefined;
        await expect(
            service.getArtifactQueryResults(user, {
                ...options,
                cached: false,
            }),
        ).rejects.toThrow(/Run the query again\.$/);
        history.requestParameters.resultArtifact = binding;
        history.requestParameters.resultArtifact!.versionUuid =
            'another-version';
        await expect(
            service.getArtifactQueryResults(user, {
                ...options,
                cached: false,
            }),
        ).rejects.toThrow(ForbiddenError);
        expect(getDownloadStream).not.toHaveBeenCalled();
    });

    it('preserves flag-off person reads and limits the kill switch to producer matching', async () => {
        const {
            service,
            user,
            options,
            producer,
            claim,
            flags,
            config,
            input,
            getDownloadStream,
        } = setup();
        producer.agentIdentity = {
            ...claim,
            act: { ...claim.act, agent_uuid: 'another-agent' },
        };
        config.ai.agentResultIdentityCheckEnabled = false;
        await expect(
            service.getArtifactQueryResults(user, options),
        ).resolves.toMatchObject({ status: QueryHistoryStatus.READY });
        flags.enabled = false;
        await expect(
            service.getArtifactQueryResults(user, options),
        ).resolves.toMatchObject({ status: QueryHistoryStatus.READY });
        getDownloadStream.mockClear();
        input.queryUuid = 'changed-query';
        await expect(
            service.getArtifactQueryResults(user, options),
        ).rejects.toThrow(ForbiddenError);
        expect(getDownloadStream).not.toHaveBeenCalled();
    });
    it('keeps a non-owner rerun as a person despite a forged request agent UUID', async () => {
        const {
            service,
            asyncService,
            user,
            options,
            artifact,
            thread,
            producer,
            history,
        } = setup();
        artifact.chartConfig = { source: 'sql', sql: 'select 1', limit: 2 };
        thread.user.uuid = 'another-owner';
        const execute = vi
            .spyOn(asyncService, 'executeAsyncSqlQuery')
            .mockImplementation(async () => {
                const scope = agentExecutionContext.getStore();
                expect(scope).toBeUndefined();
                producer.agentIdentity = null;
                history.agentIdentity = null;
                return {
                    queryUuid: 'execution',
                    fields: {},
                    cacheMetadata: { cacheHit: false },
                } as never;
            });
        await service.getArtifactVizQuery(user, {
            ...options,
            ...{ agentActor: { agentUuid: 'forged-request-agent' } },
        });
        expect(execute).toHaveBeenCalledOnce();
        expect(execute.mock.calls[0][0]).not.toHaveProperty('agentActor');
        expect(history.agentIdentity).toBeNull();
        expect(producer.agentIdentity).toBeNull();
        expect(agentExecutionContext.getStore()).toBeUndefined();
    });

    it('lets the owner of a metadata-only agent chart run and read it as a person', async () => {
        const { service, asyncService, user, options, artifact, agent } =
            setup();
        agent.enableDataAccess = false;
        artifact.chartConfig = { source: 'sql', sql: 'select 1', limit: 2 };
        const execute = vi
            .spyOn(asyncService, 'executeAsyncSqlQuery')
            .mockImplementation(async () => {
                expect(agentExecutionContext.getStore()).toBeUndefined();
                return {
                    queryUuid: 'execution',
                    fields: {},
                    cacheMetadata: { cacheHit: false },
                } as never;
            });
        await expect(
            service.getArtifactVizQuery(user, options),
        ).resolves.toMatchObject({ query: { queryUuid: 'execution' } });
        expect(execute).toHaveBeenCalledOnce();
        const personResults = {
            status: QueryHistoryStatus.READY,
            rows: [{ one: 1 }],
        } as unknown as Awaited<
            ReturnType<AsyncQueryService['getArtifactBoundQueryResults']>
        >;
        const read = vi
            .spyOn(asyncService, 'getArtifactBoundQueryResults')
            .mockResolvedValue(personResults);
        await expect(
            service.getArtifactQueryResults(user, {
                ...options,
                cached: false,
            }),
        ).resolves.toBe(personResults);
        expect(read).toHaveBeenCalledOnce();
        expect(read.mock.calls[0][0]).toMatchObject({
            queryUuid: 'execution',
            reader: { kind: 'person', authMethod: 'session' },
        });
        expect(read.mock.calls[0][1]).toEqual({
            agentUuid: 'agent',
            artifactUuid: 'artifact',
            versionUuid: 'version',
        });
    });

    it.each([
        'createdByUserUuid',
        'agentUuid',
        'projectUuid',
        'organizationUuid',
        'threadUuid',
    ] as const)(
        'refuses a metadata-only agent owner when the prompt %s differs, before any query runs',
        async (field) => {
            const ctx = setup();
            const { service, asyncService, user, options } = ctx;
            ctx.agent.enableDataAccess = false;
            ctx.artifact.chartConfig = {
                source: 'sql',
                sql: 'select 1',
                limit: 2,
            };
            ctx.prompt[field] = 'different';
            const execute = vi.spyOn(asyncService, 'executeAsyncSqlQuery');
            const read = vi.spyOn(asyncService, 'getArtifactBoundQueryResults');
            await expect(
                service.getArtifactVizQuery(user, options),
            ).rejects.toThrow(
                new ForbiddenError('Artifact results are unavailable'),
            );
            await expect(
                service.getArtifactQueryResults(user, {
                    ...options,
                    cached: false,
                }),
            ).rejects.toThrow(
                new ForbiddenError('Artifact results are unavailable'),
            );
            expect(execute).not.toHaveBeenCalled();
            expect(read).not.toHaveBeenCalled();
        },
    );

    it('rejects a person read of an owner semantic rerun and permits its artifact-scoped read', async () => {
        const {
            service,
            asyncService,
            user,
            options,
            artifact,
            prompt,
            producer,
            history,
            getDownloadStream,
        } = setup();
        artifact.chartConfig = {
            source: 'semantic',
            config: {
                title: 'Orders',
                description: 'Orders',
                queryConfig: {
                    exploreName: 'orders',
                    dimensions: [],
                    metrics: ['orders_count'],
                    sorts: [],
                    limit: 2,
                    parameters: null,
                    customMetrics: null,
                    tableCalculations: null,
                    filters: null,
                },
                chartConfig: null,
            },
        } as typeof artifact.chartConfig;
        delete (prompt as Partial<SlackPrompt>).slackUserId;
        vi.spyOn(
            service as unknown as {
                executeAsyncAiMetricQuery: () => Promise<unknown>;
            },
            'executeAsyncAiMetricQuery',
        ).mockImplementation(async () => {
            const scope = agentExecutionContext.getStore();
            expect(scope?.agentUuid).toBe('agent');
            expect(scope?.surface).toBe(AgentActorSurface.IN_APP_AGENT);
            producer.agentIdentity = scope!.claim;
            history.agentIdentity = scope!.claim;
            return {
                queryUuid: 'execution',
                fields: {},
                cacheMetadata: { cacheHit: false },
            } as never;
        });
        await service.getArtifactVizQuery(user, options);
        expect(agentExecutionContext.getStore()).toBeUndefined();
        await expect(
            asyncService.getAsyncQueryResults({
                account: fromSession(user),
                projectUuid: 'project',
                queryUuid: 'execution',
            }),
        ).rejects.toThrow(
            'An AI agent produced these results. Run the query again to see them with your own access.',
        );
        expect(getDownloadStream).not.toHaveBeenCalled();
        await expect(
            service.getArtifactQueryResults(user, {
                ...options,
                cached: false,
            }),
        ).resolves.toMatchObject({
            status: QueryHistoryStatus.READY,
            rows: [{}],
        });
        expect(getDownloadStream).toHaveBeenCalledTimes(1);
    });
});

describe("artifact results read with the owner's own bearer token", () => {
    const mobileOauth = (sessionUser: SessionUser) =>
        fromOauth(sessionUser, {
            accessToken: 'test-oauth-token',
            client: { id: 'registered-mobile-client' },
            scope: [],
        });
    const grantOauth = (sessionUser: SessionUser) =>
        fromOauth(
            sessionUser,
            {
                accessToken: 'test-grant-token',
                client: { id: AGENT_CLIENT_IDS[AgentActorSurface.CLI] },
                scope: [],
            },
            null,
            {
                grantUuid: 'grant',
                revision: 1,
                approvedProjectUuids: ['project'],
                approvedCapabilities: [],
                expiresAt: new Date(Date.now() + 60_000),
                clientId: AGENT_CLIENT_IDS[AgentActorSurface.CLI],
                resource: 'https://lightdash.test/api',
                resourceConstraints: null,
                grantContractVersion: 1,
            } as unknown as Parameters<typeof fromOauth>[3],
        );
    const cliOauth = (sessionUser: SessionUser) =>
        fromOauth(sessionUser, {
            accessToken: 'test-cli-token',
            client: { id: AGENT_CLIENT_IDS[AgentActorSurface.CLI] },
            scope: [],
        });

    const runOwnerArtifact = async (
        ctx: ReturnType<typeof setup>,
        account: RegisteredAccount,
    ) => {
        const { service, asyncService, artifact, prompt, producer, history } =
            ctx;
        artifact.chartConfig = { source: 'sql', sql: 'select 1', limit: 2 };
        delete (prompt as Partial<SlackPrompt>).slackUserId;
        const runAccounts: RegisteredAccount[] = [];
        vi.spyOn(asyncService, 'executeAsyncSqlQuery').mockImplementation(
            async ({ account: runAccount }) => {
                const scope = agentExecutionContext.getStore();
                runAccounts.push(runAccount as RegisteredAccount);
                producer.authMethod = runAccount.authentication.type;
                producer.agentIdentity = scope?.claim ?? null;
                history.agentIdentity = scope?.claim ?? null;
                return {
                    queryUuid: 'execution',
                    fields: {},
                    cacheMetadata: { cacheHit: false },
                } as never;
            },
        );
        await Reflect.apply(service.getArtifactVizQuery, service, [
            ctx.user,
            ctx.options,
            account,
        ]);
        return runAccounts;
    };

    it.each([
        ['PAT', (u: SessionUser) => fromApiKey(u, 'test-pat')],
        ['mobile OAuth token', mobileOauth],
    ])(
        "reads the owner's in-app agent answer with the owner's %s",
        async (_name, buildAccount) => {
            const ctx = setup({ personReadAccess: true });
            const account = buildAccount(ctx.user);
            const runAccounts = await runOwnerArtifact(ctx, account);
            expect(ctx.producer.agentIdentity?.act.surface).toBe(
                AgentActorSurface.IN_APP_AGENT,
            );
            await expect(
                ctx.asyncService.getAsyncQueryResults({
                    account,
                    projectUuid: 'project',
                    queryUuid: 'execution',
                }),
            ).resolves.toMatchObject({
                status: QueryHistoryStatus.READY,
                rows: [{}],
            });
            expect(runAccounts.map((a) => a.authentication.type)).toEqual([
                account.authentication.type,
            ]);
            await expect(
                Reflect.apply(
                    ctx.service.getArtifactQueryResults,
                    ctx.service,
                    [ctx.user, { ...ctx.options, cached: false }, account],
                ),
            ).resolves.toMatchObject({
                status: QueryHistoryStatus.READY,
                rows: [{}],
            });
        },
    );

    it('does not read an old agent-produced result as the agent once Data Access is off', async () => {
        const ctx = setup({ personReadAccess: true });
        const account = fromApiKey(ctx.user, 'test-pat');
        await runOwnerArtifact(ctx, account);
        expect(ctx.producer.agentIdentity?.act.surface).toBe(
            AgentActorSurface.IN_APP_AGENT,
        );
        // Control: while Data Access is on, the owner reads it as the agent.
        await expect(
            ctx.asyncService.getAsyncQueryResults({
                account,
                projectUuid: 'project',
                queryUuid: 'execution',
            }),
        ).resolves.toMatchObject({
            status: QueryHistoryStatus.READY,
            rows: [{}],
        });
        ctx.getDownloadStream.mockClear();
        ctx.agent.enableDataAccess = false;
        await expect(
            ctx.asyncService.getAsyncQueryResults({
                account,
                projectUuid: 'project',
                queryUuid: 'execution',
            }),
        ).rejects.toThrow(
            "These results came from an AI agent and can no longer be read with this agent's Data Access. Run the query again to see them with your own access.",
        );
        expect(ctx.getDownloadStream).not.toHaveBeenCalled();
    });

    it('refuses a different agent reading the owner answer with the same message', async () => {
        const ctx = setup({ personReadAccess: true });
        const account = fromApiKey(ctx.user, 'test-pat');
        await runOwnerArtifact(ctx, account);
        await expect(
            agentExecutionContext.run(
                createAgentExecutionContext({
                    account,
                    surface: AgentActorSurface.MCP,
                    clientId: null,
                    agentUuid: null,
                    agentIdentityEnabled: true,
                }),
                () =>
                    ctx.asyncService.getAsyncQueryResults({
                        account,
                        projectUuid: 'project',
                        queryUuid: 'execution',
                    }),
            ),
        ).rejects.toThrow(
            'A different agent produced these results. Run the query again through this agent.',
        );
        expect(ctx.getDownloadStream).not.toHaveBeenCalled();
    });

    it.each([
        [
            'grant-bound OAuth token',
            grantOauth,
            "Agents can't use these results because your current agent sign-in didn't produce them. Run the query again through your agent.",
        ],
        [
            'CLI OAuth token',
            cliOauth,
            'A different agent produced these results. Run the query again through this agent.',
        ],
    ])(
        'keeps running a %s answer as the session it ran as before',
        async (_name, buildAccount, refusal) => {
            const ctx = setup({ personReadAccess: true });
            const runAccounts = await runOwnerArtifact(
                ctx,
                buildAccount(ctx.user),
            );
            expect(runAccounts.map((a) => a.authentication.type)).toEqual([
                'session',
            ]);
            await expect(
                ctx.asyncService.getAsyncQueryResults({
                    account: buildAccount(ctx.user),
                    projectUuid: 'project',
                    queryUuid: 'execution',
                }),
            ).rejects.toThrow(refusal);
            expect(ctx.getDownloadStream).not.toHaveBeenCalled();
        },
    );

    it("refuses another person's bearer token on the owner's answer", async () => {
        const ctx = setup({ personReadAccess: true });
        await runOwnerArtifact(ctx, fromApiKey(ctx.user, 'test-pat'));
        await expect(
            ctx.asyncService.getAsyncQueryResults({
                account: fromApiKey(ctx.otherUser, 'other-pat'),
                projectUuid: 'project',
                queryUuid: 'execution',
            }),
        ).rejects.toThrow(
            'An AI agent produced these results for another person. Run the query again to see them with your own access.',
        );
        expect(ctx.getDownloadStream).not.toHaveBeenCalled();
    });
});
