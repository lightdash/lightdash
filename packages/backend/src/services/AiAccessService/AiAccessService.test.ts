import { Ability } from '@casl/ability';
import {
    AGENT_CLIENT_IDS,
    AgentActorSurface,
    AgentCapability,
    AgentIdentityConnectEntryPoint,
    AgentIdentityConnectFailureReason,
    AiAccessRefusalReason,
    AiAccessRefusedError,
    AiAgentMarkerLevel,
    BigqueryAuthenticationType,
    buildAgentIdentityClaim,
    DatabricksAuthenticationType,
    FeatureFlags,
    FeatureNotEnabledError,
    ForbiddenError,
    getAiExecutionCredentialUuid,
    NotFoundError,
    ParameterError,
    ProjectType,
    QueryExecutionContext,
    QueryHistoryStatus,
    QuerySurface,
    SnowflakeAuthenticationType,
    UnexpectedServerError,
    WarehouseTypes,
    type AgentIdentityClaim,
    type AiExecutionPlan,
    type AiIdentitySource,
    type AiServiceAccountSlot,
    type AuthType,
    type CreateWarehouseCredentials,
    type OrganizationAgentIdentityRule,
    type PossibleAbilities,
    type QueryHistory,
    type QueryResultProducer,
    type SessionUser,
    type UpdateOrganizationAgentIdentityRule,
} from '@lightdash/common';
import { exchangeDatabricksOAuthCredentials } from '@lightdash/warehouses';
import { LightdashAnalytics } from '../../analytics/LightdashAnalytics';
import {
    fromOauth,
    fromServiceAccount,
    toSessionUser,
} from '../../auth/account/account';
import { buildAccount } from '../../auth/account/account.mock';
import { snowflakeOAuthRefreshClient as refresh } from '../../auth/snowflakeOAuthRefresh';
import { lightdashConfigMock } from '../../config/lightdashConfig.mock';
import { type LightdashConfig } from '../../config/parseConfig';
import { setupGrantAuthentication } from '../../controllers/authentication/agentConnectionGrants.mock';
import { allowApiKeyAuthentication } from '../../controllers/authentication/middlewares';
import Logger from '../../logging/logger';
import * as auditLogger from '../../logging/winston';
import { withCause } from '../../logging/withCause';
import { AgentCapabilityPolicyModel } from '../../models/AgentCapabilityPolicyModel';
import {
    type AiServiceAccountCredentialsModel,
    type AiServiceAccountSecrets,
} from '../../models/AiServiceAccountCredentialsModel/AiServiceAccountCredentialsModel';
import {
    athenaConnection,
    athenaSecrets,
    clickhouseConnection,
    clickhouseSecrets,
    postgresConnection,
    postgresSecrets,
    redshiftConnection,
    redshiftSecrets,
    snowflakeSecrets,
    trinoConnection,
    trinoSecrets,
} from '../../models/AiServiceAccountCredentialsModel/AiServiceAccountCredentialsModel.mock';
import { type FeatureFlagModel } from '../../models/FeatureFlagModel/FeatureFlagModel';
import { type OrganizationAgentIdentityRulesModel } from '../../models/OrganizationAgentIdentityRulesModel';
import { type OrganizationAgentIdentitySettingsModel } from '../../models/OrganizationAgentIdentitySettingsModel';
import { type OrganizationSnowflakeAgentClientModel } from '../../models/OrganizationSnowflakeAgentClientModel';
import { type ProjectModel } from '../../models/ProjectModel/ProjectModel';
import {
    type QueryHistoryModel,
    type QueryHistoryWithLineage,
} from '../../models/QueryHistoryModel/QueryHistoryModel';
import { createDatabase } from '../../models/RefreshTokenRotation/fakeKnex.mock';
import { RefreshTokenRotation } from '../../models/RefreshTokenRotation/RefreshTokenRotation';
import { type UserModel } from '../../models/UserModel';
import { type UserWarehouseCredentialsModel } from '../../models/UserWarehouseCredentials/UserWarehouseCredentialsModel';
import { type WarehouseConnectionModel } from '../../models/WarehouseConnectionModel/WarehouseConnectionModel';
import { getWarehouseIdentityFingerprint } from '../../utils/queryResultProducer';
import { withNewWarehouseCredentialVersion } from '../../utils/warehouseCredentialVersion';
import { sessionUser } from '../UserService.mock';
import { aiServiceAccountCredentialResolvers } from '../WarehouseClientFactory/aiServiceAccountCredentialResolvers';
import { connectionContextFromAccount } from '../WarehouseClientFactory/ConnectionContext';
import {
    credentialResolution,
    type MaterializedCredentials,
} from '../WarehouseClientFactory/CredentialResolver';
import { AgentCredentialResolutionError } from '../WarehouseClientFactory/resolvers/AgentCredentialResolutionError';
import { AgentSignInResolverHarness } from '../WarehouseClientFactory/resolvers/SnowflakeAgentSignInCredentialResolver.mock';
import { WarehouseClientFactory } from '../WarehouseClientFactory/WarehouseClientFactory';
import {
    agentActionTestCases,
    withAgentActionScope,
} from './agentActionTestUtils.mock';
import {
    agentExecutionContext,
    buildResultReader,
    createAgentExecutionContext,
} from './agentExecutionContext';
import {
    AiSessionFailureReason,
    type AiSessionProbeResult,
} from './agentSession';
import {
    agentSignInResolverMock,
    type AgentSignInTestSteps,
    type TestResolvedAgentCredentials,
} from './agentSignInTestSteps.mock';
import {
    AiAccessService,
    type AgentResultReadAccess,
    type AgentResultReadDecision,
    type ResolvePlanArgs,
} from './AiAccessService';
import {
    aiAgentMarkerMock,
    aiExecutionPlanMock,
    aiServiceAccountPlanMock,
    markedPersonPlanMock,
} from './AiAccessService.mock';
import { snowflakeAgentClientMock } from './SnowflakeAgentClientResolver.mock';

const connection: CreateWarehouseCredentials =
    withNewWarehouseCredentialVersion({
        type: WarehouseTypes.POSTGRES,
        host: 'localhost',
        port: 5432,
        user: 'connection',
        password: 'test',
        dbname: 'test',
        schema: 'public',
    });
const snowflake: CreateWarehouseCredentials = withNewWarehouseCredentialVersion(
    {
        type: WarehouseTypes.SNOWFLAKE,
        account: 'account',
        user: 'person',
        password: 'test',
        database: 'test',
        warehouse: 'test',
        schema: 'public',
    },
);

vi.mock('@lightdash/warehouses', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@lightdash/warehouses')>()),
    exchangeDatabricksOAuthCredentials: vi.fn(),
}));

const args: ResolvePlanArgs = {
    agentIdentity: buildAgentIdentityClaim({
        subject: { type: 'user', uuid: 'user' },
        surface: AgentActorSurface.IN_APP_AGENT,
        clientId: 'lightdash-chat',
    }),
    evaluation: { kind: 'query', surface: QuerySurface.APP },
    projectUuid: 'project',
    organizationUuid: 'org',
    warehouseConnectionUuid: null,
    connection,
    context: QueryExecutionContext.AI,
    userUuid: 'user',
    isRegisteredUser: true,
    isServiceAccount: false,
};
const account = buildAccount();
account.user.ability = new Ability<PossibleAbilities>([
    { action: 'manage', subject: 'Project' },
]);
const viewer = {
    ...account,
    user: {
        ...account.user,
        ability: new Ability<PossibleAbilities>([
            { action: 'view', subject: 'Project' },
        ]),
    },
};

const agentReader = agentExecutionContext.run(
    createAgentExecutionContext({
        account,
        surface: AgentActorSurface.IN_APP_AGENT,
        clientId: 'lightdash-chat',
        agentUuid: 'test-agent',
        agentIdentityEnabled: true,
    }),
    () => buildResultReader(account, QueryExecutionContext.AI),
);
const agentProducer = (
    generation: string | null = null,
    warehouseConnectionUuid: string | null = null,
    serviceAccount: { uuid: string; sourceProjectUuid: string } | null = null,
): QueryResultProducer => {
    let credentialOwner: QueryResultProducer['credentialOwner'] = {
        kind: 'shared_connection',
        identityFingerprint: getWarehouseIdentityFingerprint(connection),
    };
    if (serviceAccount)
        credentialOwner = {
            kind: 'ai_service_account',
            credentialUuid: serviceAccount.uuid,
            generation: generation!,
            sourceProjectUuid: serviceAccount.sourceProjectUuid,
        };
    else if (generation)
        credentialOwner = {
            kind: 'agent_sign_in',
            userUuid: account.user.id,
            generation,
        };
    return {
        version: 1,
        authMethod: 'session',
        agentIdentity: agentReader.kind === 'agent' ? agentReader.claim : null,
        warehouseConnectionUuid,
        credentialOwner,
    };
};
const readAgentResults = (
    service: AiAccessService,
    ...[readerAccount, projectUuid, history, options]: Parameters<
        AiAccessService['assertCanReadResults']
    >
) =>
    service.assertCanReadResults(readerAccount, projectUuid, history, {
        reader: agentExecutionContext.run(
            createAgentExecutionContext({
                account: readerAccount,
                surface: AgentActorSurface.IN_APP_AGENT,
                clientId: 'lightdash-chat',
                agentUuid: 'test-agent',
                agentIdentityEnabled: true,
            }),
            () => buildResultReader(readerAccount, QueryExecutionContext.AI),
        ),
        ...options,
    });

const setup = (
    agentResultIdentityCheckEnabled = true,
    agentResultReadAccess: AgentResultReadAccess | null = null,
) => {
    const provider = {
        warehouseType: WarehouseTypes.SNOWFLAKE,
        configurationError: vi.fn(async (): Promise<string | null> => null),
        missingPrerequisite: vi.fn(
            async (): Promise<AiAccessRefusalReason | null> => null,
        ),
        mint: vi.fn(
            async (): Promise<
                TestResolvedAgentCredentials<
                    Extract<
                        CreateWarehouseCredentials,
                        { type: WarehouseTypes.SNOWFLAKE }
                    >
                >
            > => ({
                identityUuid: 'agent-credential',
                credentials: snowflake,
                assurances: [{ kind: 'agent_session_active' }],
                expiresAt: null,
            }),
        ),
        probe: vi.fn(async (): Promise<AiSessionProbeResult> => ({
            ok: true,
            checkedAt: new Date(),
            observed: {},
        })),
    } satisfies AgentSignInTestSteps;
    const flags = { get: vi.fn(async () => ({ enabled: true })) };
    const projects = {
        getAllByOrganizationUuid: vi.fn(async () => [
            { projectUuid: 'project', warehouseType: WarehouseTypes.SNOWFLAKE },
        ]),
        getSummary: vi.fn(async (_uuid: string) => ({
            name: null as string | null,
            organizationUuid: 'org',
        })),
        getWarehouseCredentialsForBinding: vi.fn(
            async (): Promise<CreateWarehouseCredentials> => connection,
        ),
    };
    const connections = {
        getProject: vi.fn(async () => ({ projectUuid: 'project' })),
        get: vi.fn().mockResolvedValue({ isOriginal: false }),
        list: vi.fn().mockResolvedValue([]),
        getCredentials: vi.fn(
            async (): Promise<CreateWarehouseCredentials> => connection,
        ),
    };
    const historyModel = {
        getDuckdbExecution: vi.fn().mockResolvedValue(null),
        get: vi.fn(),
    };
    Object.assign(historyModel, {
        getManyWithDuckdbExecutions: vi.fn(async (uuids: string[]) =>
            Promise.all(
                uuids.map(async (uuid) => ({
                    queryHistory: await historyModel.get(uuid),
                    execution: await historyModel.getDuckdbExecution(uuid),
                })),
            ),
        ),
    });
    const registry = vi.fn(
        (_type: WarehouseTypes): AgentSignInTestSteps => provider,
    );
    const organizationSettings = {
        get: vi.fn(async () => ({ requireVerifiedAgentSessions: true })),
        upsert: vi.fn(
            async (
                _organizationUuid: string,
                settings: { requireVerifiedAgentSessions: boolean },
            ) => ({
                settings,
                previousSource: 'marked_person' as AiIdentitySource,
                changed: settings.requireVerifiedAgentSessions,
            }),
        ),
    };
    const credentials = {
        findAiCredentialWithSecrets: vi.fn(async () => ({
            uuid: 'agent-credential',
            expiresAt: new Date('2030-01-01T00:00:00Z'),
            credentials: { type: WarehouseTypes.SNOWFLAKE },
        })),
    };
    const analytics = { track: vi.fn<LightdashAnalytics['track']>() };
    const organizationRules = {
        get: vi.fn(
            async (
                _org: string,
                type: WarehouseTypes,
            ): Promise<UpdateOrganizationAgentIdentityRule> => ({
                source:
                    type === WarehouseTypes.SNOWFLAKE
                        ? 'agent_sign_in'
                        : 'marked_person',
            }),
        ),
        list: vi.fn(async (): Promise<OrganizationAgentIdentityRule[]> => [
            {
                warehouseType: WarehouseTypes.SNOWFLAKE,
                source: 'marked_person',
                projectsMissingAiServiceAccount: null,
            },
            {
                warehouseType: WarehouseTypes.BIGQUERY,
                source: 'marked_person',
                projectsMissingAiServiceAccount: null,
            },
        ]),
        set: vi.fn(
            async (): Promise<{
                previousSource: AiIdentitySource;
                changed: boolean;
            }> => ({ previousSource: 'marked_person', changed: true }),
        ),
    };
    const slots = {
        findProjectsMissingSlot: vi.fn(
            async (): Promise<{ projectUuid: string; name: string }[]> => [],
        ),
        getSecrets: vi
            .fn<
                (uuid: string) => Promise<{
                    slot: AiServiceAccountSlot;
                    secrets: AiServiceAccountSecrets;
                } | null>
            >()
            .mockResolvedValue(null),
        getSlot: vi
            .fn<AiServiceAccountCredentialsModel['getSlot']>()
            .mockResolvedValue(null),
    };
    const users = {
        getUserDetailsByUuid: vi.fn(async () => ({
            email: 'a.b+tag@example.test',
        })),
    };
    const resolveWarehouseCredentials = vi.fn(async () => ({
        warehouseCredentials: connection as CreateWarehouseCredentials,
        aiPlan: null,
        warehouseConnectionUuid: null,
    }));
    const service = new AiAccessService({
        getAgentResultReadAccess: () => agentResultReadAccess,
        agentActionLogModel: { insert: vi.fn().mockResolvedValue(undefined) },
        getWarehouseClientFactory: () =>
            ({
                resolveWarehouseCredentials,
            }) as unknown as WarehouseClientFactory,
        organizationSnowflakeAgentClientModel: {
            getWithSecret: vi.fn().mockResolvedValue({
                organizationUuid: 'org',
                accountUrl: 'https://test-account.snowflakecomputing.com',
                accountIdentifier: 'test-account',
                clientId: 'test-client',
                clientSecret: 'test-secret',
                clientVersion: 'version-1',
                updatedAt: new Date(),
            }),
        } as unknown as OrganizationSnowflakeAgentClientModel,
        aiServiceAccountCredentialsModel:
            slots as unknown as AiServiceAccountCredentialsModel,
        userWarehouseCredentialsModel:
            credentials as unknown as UserWarehouseCredentialsModel,
        analytics,
        organizationAgentIdentityRulesModel:
            organizationRules as unknown as OrganizationAgentIdentityRulesModel,
        organizationAgentIdentitySettingsModel:
            organizationSettings as unknown as OrganizationAgentIdentitySettingsModel,
        lightdashConfig: {
            ...lightdashConfigMock,
            ai: { ...lightdashConfigMock.ai, agentResultIdentityCheckEnabled },
            siteUrl: 'https://lightdash.example',
            license: {
                ...lightdashConfigMock.license,
                licenseKey: 'test-license',
            },
        } as LightdashConfig,
        featureFlagModel: flags as unknown as FeatureFlagModel,
        projectModel: projects as unknown as ProjectModel,
        queryHistoryModel: historyModel as unknown as QueryHistoryModel,
        warehouseConnectionModel:
            connections as unknown as WarehouseConnectionModel,
        userModel: users as unknown as UserModel,
        agentSignInCredentialResolver: agentSignInResolverMock(() =>
            registry(WarehouseTypes.SNOWFLAKE),
        ),
    });
    return {
        resolveWarehouseCredentials,
        users,
        analytics,
        service,
        slots,
        historyModel,
        credentials,
        organizationSettings,
        organizationRules,
        provider,
        flags,
        registry,
        projects,
        connections,
    };
};

const testAuthMethod = (claim: AgentIdentityClaim | null): AuthType => {
    if (claim?.act.surface !== AgentActorSurface.MCP) return 'session';
    return claim.act.client_id === null ? 'pat' : 'oauth';
};

describe('AiAccessService', () => {
    test.each([
        [
            QueryExecutionContext.AI,
            QuerySurface.APP,
            null,
            false,
            AgentActorSurface.IN_APP_AGENT,
            'lightdash-chat',
        ],
        [
            QueryExecutionContext.MCP_RUN_SQL,
            QuerySurface.MCP,
            'OAuth.Client',
            false,
            AgentActorSurface.MCP,
            'OAuth.Client',
        ],
        [
            QueryExecutionContext.MCP_RUN_SQL,
            QuerySurface.MCP,
            null,
            false,
            AgentActorSurface.MCP,
            null,
        ],
        [
            QueryExecutionContext.AI,
            QuerySurface.CLI,
            null,
            false,
            AgentActorSurface.CLI,
            'lightdash-cli',
        ],
        [
            QueryExecutionContext.DATA_APP_SAMPLE,
            QuerySurface.APP,
            null,
            false,
            AgentActorSurface.DATA_APP,
            'lightdash-data-app',
        ],
        [
            QueryExecutionContext.MCP_RUN_SQL,
            QuerySurface.MCP,
            null,
            true,
            AgentActorSurface.MCP,
            null,
        ],
    ] as const)(
        'records both identities for %s on %s (%s, service account=%s)',
        async (
            context,
            surface,
            oauthClientId,
            isServiceAccount,
            actorSurface,
            clientId,
        ) => {
            const { service } = setup();
            const plan = await service.resolvePlan({
                ...args,
                context,
                evaluation: { kind: 'query', surface },
                oauthClientId,
                isServiceAccount,
                serviceAccountUuid: isServiceAccount ? 'service-account' : null,
                agentIdentity:
                    surface === QuerySurface.CLI
                        ? null
                        : buildAgentIdentityClaim({
                              subject: {
                                  type: isServiceAccount
                                      ? 'service_account'
                                      : 'user',
                                  uuid: isServiceAccount
                                      ? 'service-account'
                                      : 'user',
                              },
                              surface: actorSurface,
                              clientId,
                          }),
            });
            expect(plan?.agentIdentity ?? null).toEqual(
                surface === QuerySurface.CLI
                    ? null
                    : buildAgentIdentityClaim({
                          subject: {
                              type: isServiceAccount
                                  ? 'service_account'
                                  : 'user',
                              uuid: isServiceAccount
                                  ? 'service-account'
                                  : 'user',
                          },
                          surface: actorSurface,
                          clientId,
                      }),
            );
        },
    );

    test.each([
        [AgentActorSurface.SLACK_AGENT, 'A123'],
        [AgentActorSurface.SLACK_AGENT, null],
        [AgentActorSurface.AI_SUMMARY, 'lightdash-ai-summary'],
    ] as const)(
        'uses async-scoped %s client %s only after enablement',
        async (surface, clientId) => {
            const { service, flags } = setup();
            await agentExecutionContext.run(
                createAgentExecutionContext({
                    account: buildAccount(),
                    surface,
                    clientId,
                    agentUuid: null,
                    agentIdentityEnabled: true,
                }),
                async () => {
                    const scope = agentExecutionContext.getStore()!;
                    const plan = await service.resolvePlan({
                        ...args,
                        userUuid: scope.writerUuid,
                        agentIdentity: scope.claim,
                    });
                    expect(plan?.agentIdentity).toEqual(
                        buildAgentIdentityClaim({
                            subject: { type: 'user', uuid: scope.writerUuid },
                            surface,
                            clientId,
                        }),
                    );
                    flags.get.mockResolvedValue({ enabled: false });
                    expect(await service.resolvePlan(args)).toBeNull();
                },
            );
            expect(agentExecutionContext.getStore()).toBeUndefined();
        },
    );

    test('ordinary CLI queries do not enter agent evaluation', async () => {
        const { service, flags } = setup();
        expect(
            await service.resolvePlan({
                ...args,
                agentIdentity: null,
                context: QueryExecutionContext.CLI,
                evaluation: { kind: 'query', surface: QuerySurface.CLI },
            }),
        ).toBeNull();
        expect(flags.get).not.toHaveBeenCalled();
    });

    test('builds the chat claim after the existing flag check', async () => {
        const { service, flags, organizationRules } = setup();
        expect((await service.resolvePlan(args))?.agentIdentity).toEqual({
            sub: 'user:user',
            subject: { type: 'user', uuid: 'user' },
            act: {
                sub: 'in_app_agent:lightdash-chat',
                surface: 'in_app_agent',
                client_id: 'lightdash-chat',
                agent_uuid: null,
            },
        });
        expect(flags.get).toHaveBeenCalledOnce();
        expect(organizationRules.get).toHaveBeenCalledOnce();
    });
    test('uses the service account UUID instead of its backing user', async () => {
        const { service } = setup();
        const plan = await service.resolvePlan({
            ...args,
            isServiceAccount: true,
            serviceAccountUuid: 'service-account',
            agentIdentity: buildAgentIdentityClaim({
                subject: { type: 'service_account', uuid: 'service-account' },
                surface: AgentActorSurface.IN_APP_AGENT,
                clientId: 'lightdash-chat',
            }),
        });
        expect(plan?.agentIdentity?.subject).toEqual({
            type: 'service_account',
            uuid: 'service-account',
        });
        expect(plan?.agentIdentity?.sub).toBe(
            'service_account:service-account',
        );
    });
    test('omits the claim and all model reads when the flag is off', async () => {
        const {
            service,
            flags,
            organizationRules,
            credentials,
            slots,
            projects,
            connections,
            historyModel,
            registry,
            users,
        } = setup();
        flags.get.mockResolvedValue({ enabled: false });
        expect(await service.resolvePlan(args)).toBeNull();
        expect(flags.get).toHaveBeenCalledOnce();
        for (const model of [
            organizationRules,
            credentials,
            slots,
            projects,
            connections,
            historyModel,
            users,
        ]) {
            for (const method of Object.values(model))
                expect(method).not.toHaveBeenCalled();
        }
        expect(registry).not.toHaveBeenCalled();
    });
    test.each([QuerySurface.MCP, QuerySurface.SLACK, QuerySurface.API])(
        'records an explicit refusal actor for %s',
        (surface) => {
            const { service, analytics } = setup();
            service.trackQueryRefusal(
                {
                    ...args,
                    evaluation: { kind: 'query', surface },
                    warehouseType: WarehouseTypes.POSTGRES,
                },
                AiAccessRefusalReason.NEEDS_SIGN_IN,
            );
            expect(analytics.track).toHaveBeenCalledWith(
                expect.objectContaining({
                    properties: expect.objectContaining({
                        actor:
                            surface === QuerySurface.API
                                ? null
                                : {
                                      surface:
                                          surface === QuerySurface.MCP
                                              ? 'mcp'
                                              : 'slack_agent',
                                      clientId: null,
                                  },
                    }),
                }),
            );
        },
    );
    test('keeps a supplied actor client on the claim, log and refusal event', async () => {
        const { service, analytics } = setup();
        const agentActor = {
            surface: AgentActorSurface.MCP,
            clientId: 'oauth-client',
        };
        const plan = await service.resolvePlan({
            ...args,
            agentActor,
            agentIdentity: buildAgentIdentityClaim({
                subject: { type: 'user', uuid: args.userUuid },
                ...agentActor,
            }),
        });
        expect(plan?.agentIdentity?.act).toEqual({
            sub: 'mcp:oauth-client',
            surface: AgentActorSurface.MCP,
            client_id: 'oauth-client',
            agent_uuid: null,
        });
        const info = vi
            .spyOn(service['logger'], 'info')
            .mockImplementation(() => service['logger']);
        service.recordQuery({
            queryUuid: 'query',
            projectUuid: 'project',
            warehouseConnectionUuid: null,
            plan: plan!,
            context: args.context,
        });
        expect(info).toHaveBeenCalledWith(
            'Agent query',
            expect.objectContaining({
                actorSurface: AgentActorSurface.MCP,
                actorClientId: 'oauth-client',
            }),
        );
        info.mockRestore();
        service.trackQueryRefusal(
            { ...args, agentActor, warehouseType: connection.type },
            AiAccessRefusalReason.NEEDS_SIGN_IN,
        );
        expect(analytics.track).toHaveBeenCalledWith(
            expect.objectContaining({
                properties: expect.objectContaining({ actor: agentActor }),
            }),
        );
    });
    test('does not misidentify an unknown service account as its backing user', async () => {
        const { service } = setup();
        expect(
            await service.resolvePlan({ ...args, isServiceAccount: true }),
        ).toBeNull();
    });
    test('preserves an explicitly unknown refusal actor', () => {
        const { service, analytics } = setup();
        service.trackQueryRefusal(
            {
                ...args,
                agentActor: null,
                evaluation: { kind: 'query', surface: QuerySurface.MCP },
                warehouseType: connection.type,
            },
            AiAccessRefusalReason.NEEDS_SIGN_IN,
        );
        expect(analytics.track).toHaveBeenCalledWith(
            expect.objectContaining({
                properties: expect.objectContaining({ actor: null }),
            }),
        );
    });
    describe('query refusal analytics', () => {
        const queryArgs: ResolvePlanArgs = { ...args, connection: snowflake };
        const properties = {
            organizationId: 'org',
            projectId: 'project',
            userId: 'user',
            warehouseConnectionId: null,
            surface: QuerySurface.APP,
            warehouseType: WarehouseTypes.SNOWFLAKE,
            actor: { surface: 'in_app_agent', clientId: 'lightdash-chat' },
        };

        test.each([
            AiAccessRefusalReason.SERVICE_ACCOUNT,
            AiAccessRefusalReason.EMBED_NOT_SUPPORTED,
            AiAccessRefusalReason.WAREHOUSE_NOT_SUPPORTED,
            AiAccessRefusalReason.PRINCIPAL_FAILED,
            AiAccessRefusalReason.NEEDS_SIGN_IN,
            AiAccessRefusalReason.SIGN_IN_EXPIRED,
        ])('tracks %s with exact properties', async (reason) => {
            const { service, provider, analytics } = setup();
            if (reason === AiAccessRefusalReason.WAREHOUSE_NOT_SUPPORTED) {
                provider.configurationError.mockResolvedValue(
                    'private configuration',
                );
            } else if (reason === AiAccessRefusalReason.PRINCIPAL_FAILED) {
                provider.probe.mockResolvedValue({
                    ok: false,
                    transient: false,
                    cause: null,
                    checkedAt: new Date(),
                    observed: {},
                    reason: AiSessionFailureReason.NOT_AGENT_SESSION,
                    message: 'private provider message',
                });
            } else {
                provider.mint.mockRejectedValue(
                    new AiAccessRefusedError(reason),
                );
            }
            const anonymous =
                reason === AiAccessRefusalReason.SERVICE_ACCOUNT ||
                reason === AiAccessRefusalReason.EMBED_NOT_SUPPORTED;
            await expect(
                service.resolvePlan({
                    ...queryArgs,
                    serviceAccountUuid:
                        reason === AiAccessRefusalReason.SERVICE_ACCOUNT
                            ? 'service-account'
                            : null,
                    agentIdentity: buildAgentIdentityClaim({
                        subject: {
                            type:
                                reason === AiAccessRefusalReason.SERVICE_ACCOUNT
                                    ? 'service_account'
                                    : 'user',
                            uuid:
                                reason === AiAccessRefusalReason.SERVICE_ACCOUNT
                                    ? 'service-account'
                                    : 'user',
                        },
                        surface: AgentActorSurface.IN_APP_AGENT,
                        clientId: 'lightdash-chat',
                    }),
                    isServiceAccount:
                        reason === AiAccessRefusalReason.SERVICE_ACCOUNT,
                    isRegisteredUser:
                        reason !== AiAccessRefusalReason.EMBED_NOT_SUPPORTED,
                }),
            ).rejects.toMatchObject({ refusal: { reason } });
            const event = {
                ...(anonymous
                    ? { anonymousId: LightdashAnalytics.anonymousId }
                    : { userId: 'user' }),
                event: 'query.refused',
                properties: {
                    inheritedFromProjectUuid: null,
                    ...properties,
                    userId: anonymous ? null : 'user',
                    reason,
                },
            };
            expect(analytics.track.mock.calls).toEqual([
                [event],
                ...(reason === AiAccessRefusalReason.SIGN_IN_EXPIRED
                    ? [
                          [
                              {
                                  ...event,
                                  event: 'agent_identity.expired',
                              },
                          ],
                      ]
                    : []),
            ]);
            expect(JSON.stringify(analytics.track.mock.calls)).not.toMatch(
                /email|token|sql|private|example.test/i,
            );
        });

        test.each(['result_read', 'diagnostic'] as const)(
            'does not track %s refusals',
            async (kind) => {
                const { service, provider, analytics } = setup();
                provider.mint.mockRejectedValue(
                    new AiAccessRefusedError(
                        AiAccessRefusalReason.SIGN_IN_EXPIRED,
                    ),
                );
                await expect(
                    service.resolvePlan({ ...queryArgs, evaluation: { kind } }),
                ).rejects.toBeInstanceOf(AiAccessRefusedError);
                expect(analytics.track).not.toHaveBeenCalled();
            },
        );

        test('uses the supplied surface and extra connection', async () => {
            const { service, provider, analytics } = setup();
            provider.mint.mockRejectedValue(
                new AiAccessRefusedError(AiAccessRefusalReason.NEEDS_SIGN_IN),
            );
            await expect(
                service.resolvePlan({
                    ...queryArgs,
                    warehouseConnectionUuid: 'extra',
                    evaluation: { kind: 'query', surface: QuerySurface.SLACK },
                    agentIdentity: buildAgentIdentityClaim({
                        subject: { type: 'user', uuid: 'user' },
                        surface: AgentActorSurface.SLACK_AGENT,
                        clientId: null,
                    }),
                }),
            ).rejects.toBeInstanceOf(AiAccessRefusedError);
            expect(analytics.track).toHaveBeenCalledExactlyOnceWith({
                userId: 'user',
                event: 'query.refused',
                properties: {
                    inheritedFromProjectUuid: null,
                    ...properties,
                    warehouseConnectionId: 'extra',
                    surface: QuerySurface.SLACK,
                    actor: { surface: 'slack_agent', clientId: null },
                    reason: AiAccessRefusalReason.NEEDS_SIGN_IN,
                },
            });
        });

        test('does not track untyped errors', async () => {
            const { service, provider, analytics } = setup();
            const error = new Error('secret token SQL');
            provider.mint.mockRejectedValue(error);
            await expect(service.resolvePlan(queryArgs)).rejects.toBe(error);
            expect(analytics.track).not.toHaveBeenCalled();
        });

        test.each(['flag off', 'non-AI context', 'rule off'] as const)(
            'does not track with %s',
            async (condition) => {
                const { service, flags, organizationSettings, analytics } =
                    setup();
                if (condition === 'flag off')
                    flags.get.mockResolvedValue({ enabled: false });
                if (condition === 'rule off')
                    organizationSettings.get.mockResolvedValue({
                        requireVerifiedAgentSessions: false,
                    });
                await service.resolvePlan({
                    ...queryArgs,
                    context:
                        condition === 'non-AI context'
                            ? QueryExecutionContext.SQL_RUNNER
                            : QueryExecutionContext.AI,
                });
                expect(analytics.track).not.toHaveBeenCalled();
            },
        );

        test.each(['query.refused', 'agent_identity.expired'])(
            'keeps the expiry refusal and both track attempts when %s throws',
            async (failingEvent) => {
                const { service, provider, analytics } = setup();
                const refusal = new AiAccessRefusedError(
                    AiAccessRefusalReason.SIGN_IN_EXPIRED,
                );
                provider.mint.mockRejectedValue(refusal);
                analytics.track.mockImplementation((event) => {
                    if (event.event === failingEvent)
                        throw new Error('tracking failed');
                });
                await expect(
                    service.resolvePlan(queryArgs),
                ).rejects.toMatchObject({
                    refusal: {
                        ...refusal.refusal,
                        connectUrl:
                            'https://lightdash.example/agent/connect?project=project&redirect=%2Fagent-connected&entryPoint=chat_card',
                    },
                });
                expect(
                    analytics.track.mock.calls.map(([event]) => event.event),
                ).toEqual(['query.refused', 'agent_identity.expired']);
            },
        );

        test.each([false, true])(
            'keeps result guards silent after a query refusal (composed=%s)',
            async (composed) => {
                const {
                    service,
                    provider,
                    projects,
                    connections,
                    historyModel,
                    analytics,
                } = setup();
                provider.mint.mockRejectedValue(
                    new AiAccessRefusedError(
                        AiAccessRefusalReason.SIGN_IN_EXPIRED,
                    ),
                );
                provider.missingPrerequisite.mockResolvedValue(
                    AiAccessRefusalReason.SIGN_IN_EXPIRED,
                );
                await expect(
                    service.resolvePlan(queryArgs),
                ).rejects.toBeInstanceOf(AiAccessRefusedError);
                const resolve = vi.spyOn(service, 'trackQueryRefusal');
                const history: QueryHistory = {
                    queryUuid: 'result',
                    status: QueryHistoryStatus.READY,
                    context: QueryExecutionContext.AI,
                    requestParameters: { resultProducer: agentProducer() },
                    warehouseConnectionUuid: null,
                } as QueryHistory;
                if (composed) {
                    connections.getCredentials.mockResolvedValue(snowflake);
                    historyModel.getDuckdbExecution.mockImplementation(
                        async (uuid) =>
                            uuid === 'result'
                                ? { references: { source: 'source' } }
                                : null,
                    );
                    historyModel.get.mockResolvedValue({
                        ...history,
                        queryUuid: 'source',
                        warehouseConnectionUuid: 'extra',
                    });
                } else {
                    projects.getWarehouseCredentialsForBinding.mockResolvedValue(
                        snowflake,
                    );
                }
                const read = () =>
                    expect(
                        readAgentResults(service, account, 'project', history),
                    ).rejects.toBeInstanceOf(AiAccessRefusedError);
                await read();
                await read();
                await read();
                await service.getAiAccessForUser(queryArgs);
                expect(resolve).toHaveBeenCalledTimes(3);
                for (const [resolvedArgs] of resolve.mock.calls)
                    expect(resolvedArgs.evaluation).toEqual({
                        kind: 'result_read',
                    });
                expect(
                    analytics.track.mock.calls.map(([event]) => event.event),
                ).toEqual(['query.refused', 'agent_identity.expired']);
            },
        );
    });

    describe('updateOrganizationSettings', () => {
        const admin = buildAccount();
        admin.user.ability = new Ability<PossibleAbilities>([
            { action: 'manage', subject: 'Organization' },
        ]);

        test.each(
            (['restricted', 'admission', 'people-only'] as const).flatMap(
                (mode) =>
                    (['oauth', 'agent'] as const).map((actor) => ({
                        mode,
                        actor,
                    })),
            ),
        )(
            'refuses $actor identity changes in $mode mode with human admin access',
            async ({ mode, actor }) => {
                const { service, organizationSettings, organizationRules } =
                    setup();
                const policy = vi
                    .spyOn(AgentCapabilityPolicyModel.prototype, 'get')
                    .mockResolvedValue({
                        allowedGroupUuids:
                            mode === 'admission' ? ['allowed-group'] : null,
                        version: 1,
                        allowedCapabilities:
                            mode !== 'restricted'
                                ? null
                                : Object.values(AgentCapability),
                    });
                const oauth = fromOauth(toSessionUser(admin), {
                    accessToken: 'token',
                    client: { id: 'agent' },
                });
                const caller = actor === 'oauth' ? oauth : admin;
                const run = <T>(operation: () => Promise<T>) =>
                    actor === 'oauth'
                        ? operation()
                        : agentExecutionContext.run(
                              createAgentExecutionContext({
                                  account: admin,
                                  surface: AgentActorSurface.CLI,
                                  clientId: 'lightdash-cli',
                                  agentUuid: null,
                                  agentIdentityEnabled: true,
                              }),
                              operation,
                          );
                const expected = {
                    refusal: {
                        reason: 'agent_capability_denied',
                        settingsUrl: '/generalSettings/agentIdentity',
                    },
                };
                await expect(
                    run(() =>
                        service.updateOrganizationSettings(caller, {
                            requireVerifiedAgentSessions: false,
                        }),
                    ),
                ).rejects.toMatchObject(expected);
                await expect(
                    run(() =>
                        service.updateOrganizationRule(
                            caller,
                            WarehouseTypes.SNOWFLAKE,
                            { source: 'marked_person' } as never,
                        ),
                    ),
                ).rejects.toMatchObject(expected);
                await expect(
                    run(() =>
                        service.saveSnowflakeAgentClient(caller, {
                            accountUrl:
                                'https://account.snowflakecomputing.com',
                            clientId: 'client',
                            clientSecret: 'secret',
                        }),
                    ),
                ).rejects.toMatchObject(expected);
                expect(organizationSettings.upsert).not.toHaveBeenCalled();
                expect(organizationRules.set).not.toHaveBeenCalled();
                policy.mockRestore();
            },
        );

        test.each([
            { previousRequired: false, required: true },
            { previousRequired: true, required: false },
        ])(
            'tracks $previousRequired -> $required once',
            async ({ previousRequired, required }) => {
                const { service, organizationSettings, analytics } = setup();
                const settings = { requireVerifiedAgentSessions: required };
                organizationSettings.upsert.mockResolvedValue({
                    settings,
                    changed: previousRequired !== required,
                    previousSource: previousRequired
                        ? 'agent_sign_in'
                        : 'marked_person',
                });
                await expect(
                    service.updateOrganizationSettings(admin, settings),
                ).resolves.toMatchObject(settings);
                expect(
                    organizationSettings.upsert,
                ).toHaveBeenCalledExactlyOnceWith(
                    admin.organization.organizationUuid,
                    settings,
                );
                expect(analytics.track).toHaveBeenCalledExactlyOnceWith({
                    userId: admin.user.id,
                    event: 'agent_identity.rule_updated',
                    properties: {
                        organizationId: admin.organization.organizationUuid,
                        userId: admin.user.id,
                        warehouseType: WarehouseTypes.SNOWFLAKE,
                        source: required ? 'agent_sign_in' : 'marked_person',
                        previousSource: previousRequired
                            ? 'agent_sign_in'
                            : 'marked_person',
                    },
                });
                expect(JSON.stringify(analytics.track.mock.calls)).not.toMatch(
                    /email|token|sql/i,
                );
            },
        );

        test.each([false, true])(
            'does not track an unchanged setting %s',
            async (required) => {
                const { service, organizationSettings, analytics } = setup();
                const settings = { requireVerifiedAgentSessions: required };
                organizationSettings.upsert.mockResolvedValue({
                    settings,
                    previousSource: required
                        ? 'agent_sign_in'
                        : 'marked_person',
                    changed: false,
                });
                await expect(
                    service.updateOrganizationSettings(admin, settings),
                ).resolves.toMatchObject(settings);
                expect(analytics.track).not.toHaveBeenCalled();
            },
        );

        test('uses the saved value to decide whether the rule changed', async () => {
            const { service, organizationSettings, analytics } = setup();
            const saved = { requireVerifiedAgentSessions: false };
            organizationSettings.upsert.mockResolvedValue({
                settings: saved,
                previousSource: 'marked_person' as AiIdentitySource,
                changed: false,
            });
            await expect(
                service.updateOrganizationSettings(admin, {
                    requireVerifiedAgentSessions: true,
                }),
            ).resolves.toMatchObject(saved);
            expect(analytics.track).not.toHaveBeenCalled();
        });

        test('does not track denied access', async () => {
            const { service, organizationSettings, analytics } = setup();
            await expect(
                service.updateOrganizationSettings(viewer, {
                    requireVerifiedAgentSessions: true,
                }),
            ).rejects.toThrow(ForbiddenError);
            expect(organizationSettings.upsert).not.toHaveBeenCalled();
            expect(analytics.track).not.toHaveBeenCalled();
        });

        test('does not track a failed save', async () => {
            const { service, organizationSettings, analytics } = setup();
            organizationSettings.upsert.mockRejectedValue(
                new Error('save failed'),
            );
            await expect(
                service.updateOrganizationSettings(admin, {
                    requireVerifiedAgentSessions: true,
                }),
            ).rejects.toThrow('save failed');
            expect(analytics.track).not.toHaveBeenCalled();
        });

        test.each(['session', 'oauth'] as const)(
            'does not save or track with the flag off for %s',
            async (actor) => {
                const {
                    service,
                    organizationSettings,
                    organizationRules,
                    analytics,
                    flags,
                } = setup();
                const caller =
                    actor === 'session'
                        ? admin
                        : fromOauth(toSessionUser(admin), {
                              accessToken: 'token',
                              client: { id: 'agent' },
                          });
                flags.get.mockResolvedValue({ enabled: false });
                await expect(
                    service.updateOrganizationSettings(caller, {
                        requireVerifiedAgentSessions: true,
                    }),
                ).rejects.toMatchObject({ name: 'FeatureNotEnabledError' });
                await expect(
                    service.updateOrganizationRule(
                        caller,
                        WarehouseTypes.SNOWFLAKE,
                        { source: 'marked_person' },
                    ),
                ).rejects.toBeInstanceOf(FeatureNotEnabledError);
                expect(organizationRules.set).not.toHaveBeenCalled();
                expect(organizationSettings.upsert).not.toHaveBeenCalled();
                expect(analytics.track).not.toHaveBeenCalled();
            },
        );

        test('returns saved settings when tracking throws', async () => {
            const { service, analytics } = setup();
            analytics.track.mockImplementation(() => {
                throw new Error('tracking failed');
            });
            const settings = { requireVerifiedAgentSessions: true };
            await expect(
                service.updateOrganizationSettings(admin, settings),
            ).resolves.toMatchObject(settings);
            expect(analytics.track).toHaveBeenCalledTimes(1);
        });

        test.each(['jwt', 'service-account'])(
            'tracks a %s actor anonymously',
            async (actorType) => {
                const { service, analytics } = setup();
                const anonymous =
                    actorType === 'jwt'
                        ? buildAccount({ accountType: 'jwt' })
                        : fromServiceAccount(
                              {
                                  ...sessionUser,
                                  serviceAccount: {
                                      uuid: 'service-account-uuid',
                                  },
                              },
                              'test',
                          );
                anonymous.organization = admin.organization;
                anonymous.user.ability = admin.user.ability;
                await service.updateOrganizationSettings(anonymous, {
                    requireVerifiedAgentSessions: true,
                });
                expect(analytics.track).toHaveBeenCalledExactlyOnceWith({
                    anonymousId: LightdashAnalytics.anonymousId,
                    event: 'agent_identity.rule_updated',
                    properties: {
                        organizationId: anonymous.organization.organizationUuid,
                        userId: null,
                        warehouseType: WarehouseTypes.SNOWFLAKE,
                        source: 'agent_sign_in',
                        previousSource: 'marked_person' as AiIdentitySource,
                    },
                });
                expect(JSON.stringify(analytics.track.mock.calls)).not.toMatch(
                    /email|token|sql/i,
                );
            },
        );
    });

    describe('getAgentConnectPrompt', () => {
        const user = {
            ...sessionUser,
            organizationUuid: 'org',
            userUuid: 'user',
            ability: viewer.user.ability,
        };

        test('skips users without an organisation', async () => {
            const { service, flags } = setup();
            expect(
                await service.getAgentConnectPrompt({
                    ...user,
                    organizationUuid: undefined,
                }),
            ).toEqual({ required: false });
            expect(flags.get).not.toHaveBeenCalled();
        });

        test('skips when the flag is off', async () => {
            const { service, flags, organizationRules, projects } = setup();
            flags.get.mockResolvedValue({ enabled: false });
            expect(await service.getAgentConnectPrompt(user)).toEqual({
                required: false,
            });
            expect(flags.get).toHaveBeenCalledWith({
                user: { userUuid: 'user', organizationUuid: 'org' },
                featureFlagId: FeatureFlags.AgentIdentity,
            });
            expect(organizationRules.get).not.toHaveBeenCalled();
            expect(projects.getAllByOrganizationUuid).not.toHaveBeenCalled();
        });

        test('skips when the organisation rule is off', async () => {
            const { service, organizationRules, projects } = setup();
            organizationRules.get.mockResolvedValue({
                source: 'marked_person',
            });
            expect(await service.getAgentConnectPrompt(user)).toEqual({
                required: false,
            });
            expect(projects.getAllByOrganizationUuid).not.toHaveBeenCalled();
        });

        test.each([
            { allProjects: [] },
            {
                allProjects: [
                    {
                        projectUuid: 'project',
                        warehouseType: WarehouseTypes.POSTGRES,
                    },
                ],
            },
        ])(
            'skips when no project uses Snowflake: %j',
            async ({ allProjects }) => {
                const { service, projects, provider } = setup();
                projects.getAllByOrganizationUuid.mockResolvedValue(
                    allProjects,
                );
                expect(await service.getAgentConnectPrompt(user)).toEqual({
                    required: false,
                });
                expect(provider.missingPrerequisite).not.toHaveBeenCalled();
                expect(
                    projects.getWarehouseCredentialsForBinding,
                ).not.toHaveBeenCalled();
            },
        );

        test('skips inaccessible Snowflake projects', async () => {
            const { service, provider } = setup();
            expect(
                await service.getAgentConnectPrompt({
                    ...user,
                    ability: new Ability<PossibleAbilities>([]),
                }),
            ).toEqual({ required: false });
            expect(provider.missingPrerequisite).not.toHaveBeenCalled();
        });

        test.each([
            AiAccessRefusalReason.NEEDS_SIGN_IN,
            AiAccessRefusalReason.SIGN_IN_EXPIRED,
        ])('prompts a project viewer for %s', async (reason) => {
            const { service, projects, provider, registry, analytics } =
                setup();
            projects.getWarehouseCredentialsForBinding.mockResolvedValue(
                snowflake,
            );
            provider.missingPrerequisite.mockResolvedValue(reason);
            expect(await service.getAgentConnectPrompt(user)).toEqual({
                required: true,
                reason,
                projectUuid: 'project',
            });
            expect(projects.getAllByOrganizationUuid).toHaveBeenCalledWith(
                'org',
            );
            expect(analytics.track).not.toHaveBeenCalled();
            expect(registry).toHaveBeenCalledWith(WarehouseTypes.SNOWFLAKE);
            expect(provider.missingPrerequisite).toHaveBeenCalledWith({
                connection: { type: WarehouseTypes.SNOWFLAKE },
                person: {
                    organizationUuid: 'org',
                    userUuid: 'user',
                    email: user.email,
                },
            });
        });

        test.each([null, AiAccessRefusalReason.PRINCIPAL_FAILED])(
            'skips when the provider reports %s',
            async (reason) => {
                const { service, provider } = setup();
                provider.missingPrerequisite.mockResolvedValue(reason);
                expect(await service.getAgentConnectPrompt(user)).toEqual({
                    required: false,
                });
            },
        );
    });

    test('returns stored expiry and principal name only for connected people', async () => {
        const { service, flags, organizationRules, credentials } = setup();
        expect(
            await service.getAiAccessForUser({
                ...args,
                connection: snowflake,
            }),
        ).toMatchObject({
            identity: 'connected_person',
            refusal: null,
            expiresAt: new Date('2030-01-01T00:00:00Z'),
            principalName: 'a.b+tag@example.test',
        });
        credentials.findAiCredentialWithSecrets.mockClear();
        organizationRules.get.mockResolvedValue({
            source: 'marked_person',
        });
        expect(await service.getAiAccessForUser(args)).toMatchObject({
            identity: 'marked_person',
            expiresAt: null,
            principalName: null,
        });
        flags.get.mockResolvedValue({ enabled: false });
        expect(await service.getAiAccessForUser(args)).toMatchObject({
            identity: null,
            expiresAt: null,
            principalName: null,
        });
        expect(credentials.findAiCredentialWithSecrets).not.toHaveBeenCalled();
    });
    test.each(['me', 'capabilities', 'marker'] as const)(
        'rejects %s when agent identity is off',
        async (route) => {
            const { service, flags } = setup();
            flags.get.mockResolvedValue({ enabled: false });
            const runQuery = vi.fn();
            const requests = {
                me: () => service.getMyAccess(account, 'project', null),
                capabilities: () =>
                    service.getCapabilities(account, 'project', null),
                marker: () =>
                    service.testMarker(account, 'project', null, runQuery),
            };
            const result = requests[route]();
            await expect(result).rejects.toMatchObject({
                name: 'FeatureNotEnabledError',
                statusCode: 403,
                data: {
                    code: 'feature_not_enabled',
                    featureFlagId: FeatureFlags.AgentIdentity,
                },
            });
            expect(flags.get).toHaveBeenCalledWith({
                user: { userUuid: account.user.id, organizationUuid: 'org' },
                featureFlagId: FeatureFlags.AgentIdentity,
            });
            expect(runQuery).not.toHaveBeenCalled();
        },
    );

    describe('stored result provenance', () => {
        const history = (
            credential?: string | null,
            context = QueryExecutionContext.EXPLORE,
        ) =>
            ({
                status: QueryHistoryStatus.READY,
                context,
                warehouseConnectionUuid: null,
                requestParameters: {
                    aiSignInCredentialUuid: credential,
                    resultProducer: agentProducer(credential ?? null),
                },
            }) as QueryHistory;

        test.each([undefined, 'agent-credential'])(
            'checks Snowflake lineage on a composed result with source %s',
            async (credential) => {
                const { service, historyModel, connections } = setup();
                connections.getCredentials.mockResolvedValue(snowflake);
                historyModel.getDuckdbExecution.mockImplementation(
                    async (uuid) =>
                        uuid === 'composed'
                            ? { references: { source: 'source' } }
                            : null,
                );
                historyModel.get.mockResolvedValue({
                    ...history(credential),
                    queryUuid: 'source',
                    warehouseConnectionUuid: 'extra',
                    requestParameters: {
                        aiSignInCredentialUuid: credential,
                        resultProducer: agentProducer(
                            credential ?? null,
                            'extra',
                        ),
                    },
                });
                const reading = readAgentResults(service, account, 'project', {
                    ...history(credential),
                    queryUuid: 'composed',
                    requestParameters: {
                        sql: 'SELECT 1',
                        aiSignInCredentialUuid: credential,
                        resultProducer: agentProducer(),
                    },
                });
                if (credential) {
                    await expect(reading).resolves.toMatchObject({
                        identity: 'connected_person',
                    });
                } else {
                    await expect(reading).rejects.toMatchObject({
                        refusal: {
                            reason: AiAccessRefusalReason.RESULT_NOT_AGENT_PRODUCED,
                        },
                    });
                }
            },
        );

        test.each([true, false])(
            'checks the source identity after a cross-warehouse rule change with result checks %s',
            async (enabled) => {
                const {
                    service,
                    historyModel,
                    connections,
                    organizationRules,
                } = setup(enabled);
                const trackRefusal = vi.spyOn(service, 'trackQueryRefusal');
                connections.getCredentials.mockResolvedValue(snowflake);
                historyModel.get.mockResolvedValue({
                    ...history('agent-credential', QueryExecutionContext.AI),
                    queryUuid: 'source',
                    warehouseConnectionUuid: 'extra',
                    requestParameters: {
                        aiSignInCredentialUuid: 'agent-credential',
                        resultProducer: agentProducer(
                            'agent-credential',
                            'extra',
                        ),
                    },
                });
                const root: QueryHistoryWithLineage = {
                    ...history('agent-credential', QueryExecutionContext.AI),
                    queryUuid: 'composed',
                    requestParameters: {
                        sql: 'SELECT 1',
                        aiSignInCredentialUuid: 'agent-credential',
                        resultProducer: agentProducer(),
                    },
                    duckdbExecutionReferences: { source: 'source' },
                };
                await expect(
                    readAgentResults(service, account, 'project', root),
                ).resolves.toMatchObject({ identity: 'connected_person' });

                organizationRules.get.mockResolvedValue({
                    source: 'marked_person',
                });
                trackRefusal.mockClear();
                const reading = readAgentResults(
                    service,
                    account,
                    'project',
                    root,
                );
                if (enabled) {
                    await expect(reading).rejects.toMatchObject({
                        refusal: {
                            reason: AiAccessRefusalReason.RESULT_NOT_AGENT_PRODUCED,
                        },
                    });
                    expect(trackRefusal).toHaveBeenCalledExactlyOnceWith(
                        expect.objectContaining({
                            warehouseConnectionUuid: 'extra',
                        }),
                        AiAccessRefusalReason.RESULT_NOT_AGENT_PRODUCED,
                        null,
                    );
                } else {
                    await expect(reading).resolves.toMatchObject({
                        identity: 'marked_person',
                    });
                    expect(trackRefusal).not.toHaveBeenCalled();
                }
            },
        );

        test.each(
            ['underlying data', 'warehouse rerun'].flatMap((kind) =>
                [true, false].flatMap((enabled) =>
                    [null, undefined].map((duckdbExecutionReferences) => ({
                        kind,
                        enabled,
                        duckdbExecutionReferences,
                    })),
                ),
            ),
        )(
            'checks warehouse $kind provenance after a rule change, enabled=$enabled execution=$duckdbExecutionReferences',
            async ({ kind, enabled, duckdbExecutionReferences }) => {
                const { service, historyModel, projects, organizationRules } =
                    setup(enabled);
                projects.getWarehouseCredentialsForBinding.mockResolvedValue(
                    snowflake,
                );
                const plan = await service.resolvePlan({
                    ...args,
                    connection: snowflake,
                });
                const source = {
                    ...history(null),
                    queryUuid: 'person-source',
                };
                historyModel.get.mockResolvedValue(source);
                const root: QueryHistoryWithLineage = {
                    ...history('agent-credential', QueryExecutionContext.AI),
                    queryUuid: 'warehouse-root',
                    duckdbExecutionReferences,
                    requestParameters: {
                        aiSignInCredentialUuid:
                            getAiExecutionCredentialUuid(plan),
                        ...(kind === 'underlying data'
                            ? {
                                  underlyingDataSourceQueryUuid:
                                      source.queryUuid,
                              }
                            : { references: { source: source.queryUuid } }),
                    } as QueryHistory['requestParameters'],
                };
                organizationRules.get.mockResolvedValue({
                    source: 'marked_person',
                });
                const reading = readAgentResults(
                    service,
                    account,
                    'project',
                    root,
                );
                if (enabled) {
                    await expect(reading).rejects.toMatchObject({
                        refusal: {
                            reason: AiAccessRefusalReason.RESULT_NOT_AGENT_PRODUCED,
                        },
                    });
                } else {
                    await expect(reading).resolves.toMatchObject({
                        identity: 'marked_person',
                    });
                }
                expect(historyModel.getDuckdbExecution.mock.calls).toEqual(
                    duckdbExecutionReferences === undefined
                        ? [['warehouse-root'], ['person-source']]
                        : [['person-source']],
                );
            },
        );

        test.each([true, false])(
            'checks a nested warehouse source with lineage after a rule change, enabled=%s',
            async (enabled) => {
                const { service, historyModel, projects, organizationRules } =
                    setup(enabled);
                projects.getWarehouseCredentialsForBinding.mockResolvedValue(
                    snowflake,
                );
                const plan = await service.resolvePlan({
                    ...args,
                    connection: snowflake,
                });
                const warehouseSource = {
                    ...history('agent-credential', QueryExecutionContext.AI),
                    queryUuid: 'warehouse-source',
                    requestParameters: {
                        aiSignInCredentialUuid:
                            getAiExecutionCredentialUuid(plan),
                        underlyingDataSourceQueryUuid: 'person-source',
                    },
                } as QueryHistory;
                const personSource = {
                    ...history(null),
                    queryUuid: 'person-source',
                };
                const batch = vi.fn(async (uuids: string[]) =>
                    uuids.map((uuid) => ({
                        queryHistory:
                            uuid === warehouseSource.queryUuid
                                ? warehouseSource
                                : personSource,
                        execution: null,
                    })),
                );
                Object.assign(historyModel, {
                    getManyWithDuckdbExecutions: batch,
                });
                organizationRules.get.mockResolvedValue({
                    source: 'marked_person',
                });
                const reading = readAgentResults(service, account, 'project', {
                    ...history('agent-credential', QueryExecutionContext.AI),
                    queryUuid: 'composed',
                    duckdbExecutionReferences: {
                        source: warehouseSource.queryUuid,
                    },
                });
                if (enabled) {
                    await expect(reading).rejects.toMatchObject({
                        refusal: {
                            reason: AiAccessRefusalReason.RESULT_NOT_AGENT_PRODUCED,
                        },
                    });
                } else {
                    await expect(reading).resolves.toMatchObject({
                        identity: 'marked_person',
                    });
                }
                expect(batch.mock.calls.map(([uuids]) => uuids)).toEqual([
                    ['warehouse-source'],
                    ['person-source'],
                ]);
                expect(historyModel.getDuckdbExecution).not.toHaveBeenCalled();
            },
        );

        test.each([true, false])(
            'keeps a DuckDB result with a copied credential readable, projected provenance=%s',
            async (projected) => {
                const { service, historyModel, organizationRules } = setup();
                organizationRules.get.mockResolvedValue({
                    source: 'marked_person',
                });
                historyModel.get.mockResolvedValue({
                    ...history(null),
                    queryUuid: 'person-source',
                });
                const references = { source: 'person-source' };
                historyModel.getDuckdbExecution.mockImplementation(
                    async (uuid) =>
                        uuid === 'composed' ? { references } : null,
                );
                await expect(
                    readAgentResults(service, account, 'project', {
                        ...history(
                            'agent-credential',
                            QueryExecutionContext.AI,
                        ),
                        requestParameters: {
                            sql: 'SELECT 1',
                            aiSignInCredentialUuid: 'agent-credential',
                            resultProducer: agentProducer(),
                        },
                        queryUuid: 'composed',
                        duckdbExecutionReferences: projected
                            ? references
                            : undefined,
                    }),
                ).resolves.toMatchObject({ identity: 'marked_person' });
                expect(historyModel.getDuckdbExecution.mock.calls).toEqual(
                    projected
                        ? [['person-source']]
                        : [['composed'], ['person-source']],
                );
            },
        );

        test('does not upgrade an old composed result when its source is re-run with an agent credential', async () => {
            const { service, historyModel, connections } = setup();
            connections.getCredentials.mockResolvedValue(snowflake);
            historyModel.getDuckdbExecution.mockImplementation(async (uuid) =>
                uuid === 'composed'
                    ? { references: { source: 'source' } }
                    : null,
            );
            historyModel.get.mockResolvedValue({
                ...history('agent-credential'),
                queryUuid: 'source',
                warehouseConnectionUuid: 'extra',
            });
            await expect(
                readAgentResults(service, account, 'project', {
                    ...history(),
                    queryUuid: 'composed',
                }),
            ).rejects.toMatchObject({
                refusal: {
                    reason: AiAccessRefusalReason.RESULT_NOT_AGENT_PRODUCED,
                },
            });
        });

        test.each([undefined, 'old-credential'])(
            'refuses results from %s',
            async (credential) => {
                const { service, projects } = setup();
                projects.getWarehouseCredentialsForBinding.mockResolvedValue(
                    snowflake,
                );
                await expect(
                    readAgentResults(
                        service,
                        account,
                        'project',
                        history(credential),
                    ),
                ).rejects.toMatchObject({
                    refusal: {
                        reason: AiAccessRefusalReason.RESULT_NOT_AGENT_PRODUCED,
                    },
                });
            },
        );

        test('reads only results from the current agent credential', async () => {
            const { service, projects, provider } = setup();
            projects.getWarehouseCredentialsForBinding.mockResolvedValue(
                snowflake,
            );
            await expect(
                readAgentResults(
                    service,
                    account,
                    'project',
                    history('agent-credential', QueryExecutionContext.AI),
                ),
            ).resolves.toMatchObject({
                identity: 'connected_person',
                identityUuid: 'agent-credential',
            });
            expect(provider.probe).toHaveBeenCalledOnce();
        });

        test('refuses previously agent-produced results after disconnect', async () => {
            const { service, projects, provider } = setup();
            projects.getWarehouseCredentialsForBinding.mockResolvedValue(
                snowflake,
            );
            await service.resolvePlan({ ...args, connection: snowflake });
            await readAgentResults(
                service,
                account,
                'project',
                history('agent-credential', QueryExecutionContext.AI),
            );
            provider.mint.mockRejectedValue(
                new AiAccessRefusedError(AiAccessRefusalReason.NEEDS_SIGN_IN),
            );
            await expect(
                service.resolvePlan({ ...args, connection: snowflake }),
            ).rejects.toMatchObject({
                refusal: { reason: AiAccessRefusalReason.NEEDS_SIGN_IN },
            });
            await expect(
                readAgentResults(
                    service,
                    account,
                    'project',
                    history('agent-credential', QueryExecutionContext.AI),
                ),
            ).rejects.toMatchObject({
                refusal: {
                    reason: AiAccessRefusalReason.NEEDS_SIGN_IN,
                    action: 'sign_in',
                },
            });
        });

        test.each([WarehouseTypes.SNOWFLAKE, WarehouseTypes.POSTGRES])(
            'keeps marked-person reads for %s',
            async (type) => {
                const { service, projects, organizationRules, provider } =
                    setup();
                projects.getWarehouseCredentialsForBinding.mockResolvedValue(
                    type === WarehouseTypes.SNOWFLAKE ? snowflake : connection,
                );
                organizationRules.get.mockResolvedValue({
                    source: 'marked_person',
                });
                await expect(
                    readAgentResults(service, account, 'project', history()),
                ).resolves.toMatchObject({ identity: 'marked_person' });
                expect(provider.mint).not.toHaveBeenCalled();
            },
        );

        test('checks the result connection rather than the project default', async () => {
            const { service, connections } = setup();
            connections.getCredentials.mockResolvedValue(snowflake);
            await expect(
                readAgentResults(service, account, 'project', {
                    ...history(),
                    warehouseConnectionUuid: 'extra',
                }),
            ).rejects.toMatchObject({
                refusal: {
                    reason: AiAccessRefusalReason.RESULT_NOT_AGENT_PRODUCED,
                },
            });
            expect(connections.getCredentials).toHaveBeenCalledWith(
                expect.anything(),
                'extra',
            );
        });
    });

    describe('organization agent identity', () => {
        const snowflakeArgs = { ...args, connection: snowflake };

        test('refuses without an agent credential when the organisation requires it', async () => {
            const { service, provider, organizationRules, projects } = setup();
            organizationRules.get.mockResolvedValue({
                source: 'agent_sign_in',
            });
            projects.getWarehouseCredentialsForBinding.mockResolvedValue(
                snowflake,
            );
            provider.missingPrerequisite.mockResolvedValue(
                AiAccessRefusalReason.NEEDS_SIGN_IN,
            );
            provider.mint.mockRejectedValue(
                new AiAccessRefusedError(AiAccessRefusalReason.NEEDS_SIGN_IN),
            );
            expect(
                await service.getAiAccessForUser(snowflakeArgs),
            ).toMatchObject({
                requirementSource: 'organization',
                refusal: {
                    reason: 'needs_sign_in',
                    message:
                        'Connect your agent to the warehouse once so it can run as you.',
                },
            });
            await expect(
                service.resolvePlan(snowflakeArgs),
            ).rejects.toMatchObject({ refusal: { reason: 'needs_sign_in' } });
        });

        test('verifies a connected person plan while the organisation requires it', async () => {
            const { service, provider, organizationRules } = setup();
            organizationRules.get.mockResolvedValue({
                source: 'agent_sign_in',
            });
            provider.mint.mockResolvedValue({
                identityUuid: 'agent-credential',
                credentials: snowflake,
                assurances: [{ kind: 'agent_session_active' }],
                expiresAt: null,
            });
            expect(await service.resolvePlan(snowflakeArgs)).toMatchObject({
                identity: 'connected_person',
                assurances: [{ kind: 'agent_session_active' }],
            });
            expect(provider.probe).toHaveBeenCalledOnce();
            organizationRules.get.mockResolvedValue({
                source: 'marked_person',
            });
            expect(await service.resolvePlan(snowflakeArgs)).toMatchObject({
                identity: 'marked_person',
            });
        });

        test.each([
            [true, null],
            [true, 'extra'],
            [false, null],
            [false, 'extra'],
        ] as const)(
            'uses the organisation rule (%s) for Snowflake connection %s',
            async (orgEnabled, connectionUuid) => {
                const { service, organizationRules, projects, connections } =
                    setup();
                organizationRules.get.mockResolvedValue({
                    source: orgEnabled ? 'agent_sign_in' : 'marked_person',
                });
                projects.getWarehouseCredentialsForBinding.mockResolvedValue(
                    snowflake,
                );
                connections.getCredentials.mockResolvedValue(snowflake);
                expect(
                    await service.getMyAccess(
                        viewer,
                        'project',
                        connectionUuid,
                    ),
                ).toMatchObject({
                    requirementSource: orgEnabled ? 'organization' : null,
                    identity: orgEnabled ? 'connected_person' : 'marked_person',
                    refusal: null,
                });
                expect(
                    await service.resolvePlan({
                        ...snowflakeArgs,
                        warehouseConnectionUuid: connectionUuid,
                    }),
                ).toMatchObject({
                    identity: orgEnabled ? 'connected_person' : 'marked_person',
                });
            },
        );

        test('ignores the organization setting for other warehouses', async () => {
            const { service, organizationRules } = setup();
            organizationRules.get.mockResolvedValue({
                source: 'marked_person',
            });
            expect(await service.resolvePlan(args)).toMatchObject({
                identity: 'marked_person',
            });
            expect(await service.getAiAccessForUser(args)).toMatchObject({
                requirementSource: null,
            });
            expect(organizationRules.get).toHaveBeenCalledWith(
                'org',
                WarehouseTypes.POSTGRES,
                'person',
            );
        });

        test('keeps the feature flag gate', async () => {
            const { service, flags, organizationRules } = setup();
            organizationRules.get.mockResolvedValue({
                source: 'agent_sign_in',
            });
            flags.get.mockResolvedValue({ enabled: false });
            expect(await service.resolvePlan(snowflakeArgs)).toBeNull();
            expect(
                await service.getAiAccessForUser(snowflakeArgs),
            ).toMatchObject({ enabled: false, requirementSource: null });
        });
    });

    test('marks non-Snowflake queries without minting credentials or isolating results', async () => {
        const { service, provider } = setup();
        const plan = await service.resolvePlan(args);
        expect(plan).toMatchObject({
            identity: 'marked_person',
            audit: {
                personUuid: args.userUuid,
                principalRef: 'a.b+tag@example.test',
                queryTags: { agent: 'true' },
            },
        });
        expect(plan).not.toHaveProperty('credentials');
        expect(provider.mint).not.toHaveBeenCalled();
        expect(provider.probe).not.toHaveBeenCalled();
        expect(await service.getAiAccessForUser(args)).toMatchObject({
            enabled: true,
            identity: 'marked_person',
            principalKind: 'person',
            refusal: null,
        });
    });
    test('keeps external callers separate from registered users', async () => {
        const { service } = setup();
        const plan = await service.resolvePlan({
            ...args,
            isRegisteredUser: false,
            userUuid: 'external-person',
            agentIdentity: null,
        });
        expect(plan).toBeNull();
    });
    test('reports marked identity for non-Snowflake connections', async () => {
        const { service } = setup();
        expect(await service.getAiAccessForUser(args)).toMatchObject({
            enabled: true,
            identity: 'marked_person',
            refusal: null,
        });
    });
    test('restricts marker probes to project managers', async () => {
        const { service } = setup();
        const runQuery = vi.fn();
        await expect(
            service.testMarker(viewer, 'project', null, runQuery),
        ).rejects.toThrow(ForbiddenError);
        expect(runQuery).not.toHaveBeenCalled();
    });
    describe.each([WarehouseTypes.POSTGRES, WarehouseTypes.REDSHIFT] as const)(
        '%s identification marker',
        (type) => {
            test.each([
                ['true', 'lightdash-ai', true],
                [null, 'lightdash-ai', false],
                ['true', 'normal', false],
                [null, 'normal', false],
            ] as const)(
                'checks marker %s and application name %s',
                async (agent, applicationName, ok) => {
                    const { service, projects } = setup();
                    projects.getWarehouseCredentialsForBinding.mockResolvedValue(
                        {
                            type,
                            host: 'localhost',
                            port: 5432,
                            user: 'connection',
                            password: 'test',
                            dbname: 'test',
                            schema: 'public',
                        },
                    );
                    const runQuery = vi.fn(async () => [
                        { agent, application_name: applicationName },
                    ]);
                    expect(
                        await service.testMarker(
                            account,
                            'project',
                            null,
                            runQuery,
                        ),
                    ).toMatchObject({
                        ok,
                        level: AiAgentMarkerLevel.IDENTIFY_ONLY,
                        observed: { agent, application_name: applicationName },
                        message: ok
                            ? 'The query succeeded with agent tags sent through the listed channels. These tags identify queries; they do not enforce access.'
                            : 'The warehouse session did not report the expected agent marker.',
                    });
                    expect(runQuery).toHaveBeenCalledWith(
                        expect.stringContaining(
                            `current_setting('lightdash.agent', ${type === WarehouseTypes.POSTGRES})`,
                        ),
                    );
                },
            );
        },
    );
    test.each([true, false])(
        'reports request-bound channels when the Trino probe succeeds (%s)',
        async (succeeds) => {
            const { service, projects } = setup();
            projects.getWarehouseCredentialsForBinding.mockResolvedValue({
                type: WarehouseTypes.TRINO,
                host: 'localhost',
                port: 8080,
                http_scheme: 'http',
                user: 'agent',
                password: '',
                dbname: 'catalog',
                schema: 'public',
            });
            const runQuery = vi.fn(async () => {
                if (!succeeds) throw new Error('query failed');
                return [{ result: 1 }];
            });

            const result = await service.testMarker(
                account,
                'project',
                null,
                runQuery,
            );

            expect(result.ok).toBe(succeeds);
            expect(runQuery).toHaveBeenCalledWith('SELECT 1');
            if (succeeds) {
                expect(result.observed.channels).toBe(
                    'Client tag, Extra credential, User-Agent, SQL comment',
                );
                expect(result.message).toBe(
                    'The query carried the agent marker through the listed channels. Enforcement needs your access control plugin or policy to read it.',
                );
            }
        },
    );
    test('returns a failed marker result when the query fails', async () => {
        const { service } = setup();
        expect(
            await service.testMarker(account, 'project', null, async () => {
                throw new Error('secret');
            }),
        ).toMatchObject({ ok: false, observed: {} });
    });
    test('refuses embedded viewers distinctly from service accounts', async () => {
        const { service } = setup();
        await expect(
            service.resolvePlan({
                ...args,
                connection: snowflake,
                isRegisteredUser: false,
            }),
        ).rejects.toMatchObject({
            refusal: {
                reason: AiAccessRefusalReason.EMBED_NOT_SUPPORTED,
                message:
                    "Agents run as a signed-in person on this connection. Embedded viewers can't use them.",
            },
        });
    });
    test('gets access for the calling user with view permission', async () => {
        const { service } = setup();
        const getAccess = vi.spyOn(service, 'getAiAccessForUser');
        await service.getMyAccess(viewer, 'project', null);
        expect(getAccess).toHaveBeenCalledWith({
            projectUuid: 'project',
            warehouseConnectionUuid: null,
            connection,
            organizationUuid: 'org',
            userUuid: viewer.user.id,
            isRegisteredUser: true,
            isServiceAccount: false,
        });
    });
    test('needs no identity in a project without a warehouse', async () => {
        const { service, projects } = setup();
        projects.getWarehouseCredentialsForBinding.mockRejectedValue(
            new NotFoundError('No warehouse'),
        );
        expect(
            await service.getMyAccess(viewer, 'project', null),
        ).toMatchObject({ enabled: false, refusal: null, identity: null });
    });
    test('loads extra connection credentials in the project scope', async () => {
        const { service, connections, projects } = setup();
        const capabilities = await service.getCapabilities(
            account,
            'project',
            'extra',
        );
        expect(capabilities.marker).toEqual(aiAgentMarkerMock);
        expect(connections.getProject).toHaveBeenCalledWith('project');
        expect(connections.getCredentials).toHaveBeenCalledWith(
            { projectUuid: 'project' },
            'extra',
        );
        expect(
            projects.getWarehouseCredentialsForBinding,
        ).not.toHaveBeenCalled();
    });
    test.each([
        AiAccessRefusalReason.NEEDS_SIGN_IN,
        AiAccessRefusalReason.SIGN_IN_EXPIRED,
    ])('me returns the project connect link for %s', async (reason) => {
        const { service, provider, projects } = setup();
        projects.getWarehouseCredentialsForBinding.mockResolvedValue(snowflake);
        provider.missingPrerequisite.mockResolvedValue(reason);
        expect(
            await service.getMyAccess(viewer, 'project', null),
        ).toMatchObject({
            requirementSource: 'organization',
            expiresAt: null,
            principalName: null,
            refusal: {
                connectUrl:
                    'https://lightdash.example/agent/connect?project=project&redirect=%2Fagent-connected&entryPoint=unknown',
            },
        });
    });

    test.each([
        AiAccessRefusalReason.NEEDS_SIGN_IN,
        AiAccessRefusalReason.SIGN_IN_EXPIRED,
    ])(
        'resolvePlan includes the project connect link for %s',
        async (reason) => {
            const { service, provider } = setup();
            provider.mint.mockRejectedValue(new AiAccessRefusedError(reason));
            await expect(
                service.resolvePlan({ ...args, connection: snowflake }),
            ).rejects.toMatchObject({
                refusal: {
                    connectUrl:
                        'https://lightdash.example/agent/connect?project=project&redirect=%2Fagent-connected&entryPoint=chat_card',
                },
            });
        },
    );

    test.each([
        [QuerySurface.MCP, 'mcp_connect_link'],
        [QuerySurface.SLACK, 'slack_link'],
        [QuerySurface.APP, 'chat_card'],
        [QuerySurface.API, 'unknown'],
        [QuerySurface.CLI, 'unknown'],
    ] as const)(
        'attributes a %s query refusal to %s',
        async (surface, entryPoint) => {
            const { service, provider } = setup();
            provider.mint.mockRejectedValue(
                new AiAccessRefusedError(AiAccessRefusalReason.NEEDS_SIGN_IN),
            );
            await expect(
                service.resolvePlan({
                    ...args,
                    connection: snowflake,
                    evaluation: { kind: 'query', surface },
                    agentIdentity: buildAgentIdentityClaim({
                        subject: { type: 'user', uuid: args.userUuid },
                        surface: {
                            [QuerySurface.MCP]: AgentActorSurface.MCP,
                            [QuerySurface.SLACK]: AgentActorSurface.SLACK_AGENT,
                            [QuerySurface.API]: AgentActorSurface.API,
                            [QuerySurface.CLI]: AgentActorSurface.CLI,
                            [QuerySurface.APP]: AgentActorSurface.IN_APP_AGENT,
                        }[surface],
                        clientId: null,
                    }),
                }),
            ).rejects.toMatchObject({
                refusal: {
                    connectUrl: `https://lightdash.example/agent/connect?project=project&redirect=%2Fagent-connected&entryPoint=${entryPoint}`,
                },
            });
        },
    );

    test.each(
        Object.values(AiAccessRefusalReason).filter(
            (reason) =>
                reason !== AiAccessRefusalReason.NEEDS_SIGN_IN &&
                reason !== AiAccessRefusalReason.SIGN_IN_EXPIRED,
        ),
    )('leaves the connect URL null for %s', async (reason) => {
        const { service, provider } = setup();
        provider.missingPrerequisite.mockResolvedValue(reason);
        provider.mint.mockRejectedValue(new AiAccessRefusedError(reason));
        expect(
            await service.getAiAccessForUser({
                ...args,
                connection: snowflake,
            }),
        ).toMatchObject({ refusal: { reason, connectUrl: null } });
        await expect(
            service.resolvePlan({ ...args, connection: snowflake }),
        ).rejects.toMatchObject({ refusal: { reason, connectUrl: null } });
    });

    test('reports a missing agent connection without minting', async () => {
        const { service, provider } = setup();
        provider.missingPrerequisite.mockResolvedValue(
            AiAccessRefusalReason.NEEDS_SIGN_IN,
        );
        expect(
            await service.getAiAccessForUser({
                ...args,
                connection: snowflake,
            }),
        ).toMatchObject({
            refusal: {
                reason: AiAccessRefusalReason.NEEDS_SIGN_IN,
                action: 'sign_in',
                message:
                    'Connect your agent to the warehouse once so it can run as you.',
                settingsUrl: null,
                connectUrl:
                    'https://lightdash.example/agent/connect?project=project&redirect=%2Fagent-connected&entryPoint=unknown',
            },
        });
        expect(provider.missingPrerequisite).toHaveBeenCalledWith(
            expect.objectContaining({
                person: {
                    organizationUuid: 'org',
                    userUuid: 'user',
                    email: 'a.b+tag@example.test',
                },
            }),
        );
        expect(provider.mint).not.toHaveBeenCalled();
        expect(provider.probe).not.toHaveBeenCalled();
    });
    test.each([null, '/generalSettings/projectManagement/project/aiAccess'])(
        'links an admin refusal to organization warehouse credentials from %s',
        async (settingsUrl) => {
            const { service, provider } = setup();
            provider.missingPrerequisite.mockRejectedValue(
                new AiAccessRefusedError(
                    AiAccessRefusalReason.PRINCIPAL_FAILED,
                    {
                        settingsUrl,
                    },
                ),
            );
            expect(
                await service.getAiAccessForUser({
                    ...args,
                    connection: snowflake,
                }),
            ).toMatchObject({
                refusal: {
                    action: 'ask_admin',
                    settingsUrl: '/generalSettings/agentIdentity',
                    connectUrl: null,
                },
            });
        },
    );
    test('does not check prerequisites separately when resolving a plan', async () => {
        const { service, provider } = setup();
        await service.resolvePlan(args);
        expect(provider.missingPrerequisite).not.toHaveBeenCalled();
    });
    test.each([
        {
            plan: aiServiceAccountPlanMock,
            userUuid: 'person-uuid',
            principalKind: 'service_account',
            principalRef: 'slot-row',
        },
        {
            plan: markedPersonPlanMock,
            userUuid: 'person-uuid',
            principalKind: 'person',
            principalRef: 'person@example.test',
        },
        {
            plan: aiExecutionPlanMock,
            userUuid: 'person-uuid',
            principalKind: 'person',
            principalRef: 'ai_shared',
        },
        {
            plan: {
                ...markedPersonPlanMock,
                audit: { ...markedPersonPlanMock.audit, userUuid: null },
            },
            userUuid: null,
            principalKind: 'person',
            principalRef: 'person@example.test',
        },
    ])(
        'logs an agent query for $plan.identity with user $userUuid',
        ({ plan, userUuid, principalKind }) => {
            const { service } = setup();
            const logger = Logger.child({});
            const info = vi
                .spyOn(logger, 'info')
                .mockImplementation(() => logger);
            Object.assign(service, { logger });
            service.recordQuery({
                queryUuid: 'query',
                projectUuid: 'project',
                warehouseConnectionUuid: 'connection',
                plan,
                context: QueryExecutionContext.AI,
            });
            expect(info).toHaveBeenCalledExactlyOnceWith('Agent query', {
                inheritedFromProjectUuid: null,
                actorSurface: null,
                actorClientId: null,
                queryUuid: 'query',
                projectUuid: 'project',
                warehouseConnectionUuid: 'connection',
                userUuid,
                identity: plan.identity,
                actorKind: plan.audit.actorKind,
                credentialUuid:
                    plan.identity === 'ai_service_account'
                        ? plan.credentialUuid
                        : getAiExecutionCredentialUuid(plan),
                identityUuid:
                    plan.identity === 'marked_person'
                        ? null
                        : plan.identityUuid,
                principalKind,
                context: QueryExecutionContext.AI,
            });
            expect(JSON.stringify(info.mock.calls)).not.toMatch(
                /person@example.test|agent@example.com|ai_shared|saved-key|refresh-token|SELECT/,
            );
        },
    );
    test('ignores unscoped person queries before checking flags', async () => {
        const { service, flags } = setup();
        expect(
            await service.resolvePlan({
                ...args,
                agentIdentity: null,
                context: QueryExecutionContext.SQL_RUNNER,
            }),
        ).toBeNull();
        expect(flags.get).not.toHaveBeenCalled();
    });
    test('ignores a disabled flag', async () => {
        const { service, flags, organizationRules } = setup();
        flags.get.mockResolvedValue({ enabled: false });
        expect(await service.resolvePlan(args)).toBeNull();
        expect(organizationRules.get).not.toHaveBeenCalled();
    });
    test('uses a virtual identity for the organisation rule and verifies every execution', async () => {
        const { service, provider } = setup();
        const first = await service.resolvePlan({
            ...args,
            connection: snowflake,
        });
        const second = await service.resolvePlan({
            ...args,
            connection: snowflake,
        });
        expect(first).toMatchObject({
            identity: 'connected_person',
            identityUuid: expect.any(String),
        });
        expect(JSON.parse(JSON.stringify(second))).toEqual(
            JSON.parse(JSON.stringify(first)),
        );
        expect(first).not.toHaveProperty('principal');
        expect(provider.mint).toHaveBeenCalledTimes(2);
        expect(provider.probe).toHaveBeenCalledTimes(2);
        const other = await service.resolvePlan({
            ...args,
            connection: snowflake,
            userUuid: 'other',
        });
        expect(other).not.toEqual(first);
    });
    test('refuses an unverified Snowflake session with the admin action', async () => {
        const { service, provider } = setup();
        provider.probe.mockResolvedValue({
            ok: false,
            transient: false,
            cause: null,
            checkedAt: new Date(),
            observed: {},
            reason: AiSessionFailureReason.NOT_AGENT_SESSION,
            message: 'Inactive session',
        });
        await expect(
            service.resolvePlan({ ...args, connection: snowflake }),
        ).rejects.toMatchObject({
            refusal: {
                reason: 'principal_failed',
                action: 'ask_admin',
                settingsUrl: '/generalSettings/agentIdentity',
                connectUrl: null,
            },
        });
    });
});

describe('organization agent identity rules', () => {
    const manager = () => {
        const admin = buildAccount();
        admin.user.ability = new Ability<PossibleAbilities>([
            {
                action: 'manage',
                subject: 'Organization',
                conditions: {
                    organizationUuid: admin.organization.organizationUuid,
                },
            },
        ]);
        return admin;
    };

    describe('getProjectsWithoutAiServiceAccount', () => {
        test.each([
            WarehouseTypes.REDSHIFT,
            WarehouseTypes.BIGQUERY,
            WarehouseTypes.DATABRICKS,
            WarehouseTypes.ATHENA,
            WarehouseTypes.SNOWFLAKE,
        ])(
            'returns missing projects for an admin on %s without writing or tracking',
            async (warehouseType) => {
                const { service, slots, organizationRules, analytics } =
                    setup();
                const admin = manager();
                const missing = [
                    { projectUuid: 'missing-project', name: 'Missing project' },
                ];
                slots.findProjectsMissingSlot.mockResolvedValue(missing);
                expect(
                    await service.getProjectsWithoutAiServiceAccount(
                        admin,
                        warehouseType,
                    ),
                ).toEqual(missing);
                expect(slots.findProjectsMissingSlot).toHaveBeenCalledWith(
                    admin.organization.organizationUuid,
                    warehouseType,
                );
                expect(organizationRules.set).not.toHaveBeenCalled();
                expect(analytics.track).not.toHaveBeenCalled();
            },
        );
        test('rejects a non-admin before reading projects', async () => {
            const { service, slots, organizationRules, analytics } = setup();
            await expect(
                service.getProjectsWithoutAiServiceAccount(
                    buildAccount(),
                    WarehouseTypes.BIGQUERY,
                ),
            ).rejects.toBeInstanceOf(ForbiddenError);
            expect(slots.findProjectsMissingSlot).not.toHaveBeenCalled();
            expect(organizationRules.set).not.toHaveBeenCalled();
            expect(analytics.track).not.toHaveBeenCalled();
        });
        test('rejects an unsupported warehouse before reading projects', async () => {
            const { service, slots, organizationRules, analytics } = setup();
            await expect(
                service.getProjectsWithoutAiServiceAccount(
                    manager(),
                    WarehouseTypes.DUCKDB,
                ),
            ).rejects.toBeInstanceOf(ParameterError);
            expect(slots.findProjectsMissingSlot).not.toHaveBeenCalled();
            expect(organizationRules.set).not.toHaveBeenCalled();
            expect(analytics.track).not.toHaveBeenCalled();
        });
        test('checks the feature flag before reading projects', async () => {
            const { service, slots, flags, organizationRules, analytics } =
                setup();
            flags.get.mockResolvedValue({ enabled: false });
            await expect(
                service.getProjectsWithoutAiServiceAccount(
                    manager(),
                    WarehouseTypes.BIGQUERY,
                ),
            ).rejects.toBeInstanceOf(FeatureNotEnabledError);
            expect(slots.findProjectsMissingSlot).not.toHaveBeenCalled();
            expect(organizationRules.set).not.toHaveBeenCalled();
            expect(analytics.track).not.toHaveBeenCalled();
        });
    });

    test.each([true, false])(
        'lists missing projects only for organization managers: %s',
        async (canManage) => {
            const { service, organizationRules, slots } = setup();
            const member = canManage ? manager() : buildAccount();
            const missing = [
                { projectUuid: 'missing-project', name: 'Missing project' },
            ];
            organizationRules.list.mockResolvedValue([
                {
                    warehouseType: WarehouseTypes.SNOWFLAKE,
                    source: 'agent_sign_in',
                    projectsMissingAiServiceAccount: null,
                },
                {
                    warehouseType: WarehouseTypes.BIGQUERY,
                    source: 'ai_service_account',
                    projectsMissingAiServiceAccount: null,
                },
            ]);
            slots.findProjectsMissingSlot.mockResolvedValue(missing);
            const result = await service.getOrganizationSettings(member);
            expect(result.rules).toEqual([
                {
                    warehouseType: WarehouseTypes.SNOWFLAKE,
                    source: 'agent_sign_in',
                    projectsMissingAiServiceAccount: null,
                },
                {
                    warehouseType: WarehouseTypes.BIGQUERY,
                    source: 'ai_service_account',
                    projectsMissingAiServiceAccount: canManage ? missing : null,
                },
            ]);
            if (canManage)
                expect(
                    slots.findProjectsMissingSlot,
                ).toHaveBeenCalledExactlyOnceWith(
                    member.organization.organizationUuid,
                    WarehouseTypes.BIGQUERY,
                );
            else expect(slots.findProjectsMissingSlot).not.toHaveBeenCalled();
            expect(slots.getSecrets).not.toHaveBeenCalled();
        },
    );

    test('returns the legacy default and default enforceable rules', async () => {
        const { service, organizationSettings, organizationRules } = setup();
        const member = buildAccount();
        organizationSettings.get.mockResolvedValue({
            requireVerifiedAgentSessions: false,
        });
        expect(await service.getOrganizationSettings(member)).toEqual({
            snowflakeConfigured: true,
            requireVerifiedAgentSessions: false,
            rules: [
                {
                    warehouseType: WarehouseTypes.SNOWFLAKE,
                    source: 'marked_person',
                    projectsMissingAiServiceAccount: null,
                },
                {
                    warehouseType: WarehouseTypes.BIGQUERY,
                    source: 'marked_person',
                    projectsMissingAiServiceAccount: null,
                },
            ],
        });
        expect(organizationRules.list).toHaveBeenCalledWith(
            member.organization.organizationUuid,
        );
    });

    test.each([
        [WarehouseTypes.REDSHIFT, 'ai_service_account'],
        [WarehouseTypes.REDSHIFT, 'marked_person'],
        [WarehouseTypes.BIGQUERY, 'ai_service_account'],
        [WarehouseTypes.DATABRICKS, 'ai_service_account'],
        [WarehouseTypes.ATHENA, 'ai_service_account'],
        [WarehouseTypes.SNOWFLAKE, 'agent_sign_in'],
    ] as const)(
        'writes %s rules for the account organization',
        async (warehouseType, source) => {
            const { service, organizationRules, analytics } = setup();
            const admin = manager();
            organizationRules.get.mockResolvedValue({
                source: 'marked_person',
            });
            const rule = { source };
            expect(
                await service.updateOrganizationRule(
                    admin,
                    warehouseType,
                    rule,
                ),
            ).toEqual({
                warehouseType,
                ...rule,
                projectsMissingAiServiceAccount:
                    source === 'ai_service_account' ? [] : null,
            });
            expect(organizationRules.set).toHaveBeenCalledWith(
                admin.organization.organizationUuid,
                warehouseType,
                rule,
            );
            expect(organizationRules.get).not.toHaveBeenCalled();
            expect(analytics.track).toHaveBeenCalledTimes(1);
            expect(analytics.track).toHaveBeenCalledWith({
                event: 'agent_identity.rule_updated',
                userId: admin.user.id,
                properties: {
                    organizationId: admin.organization.organizationUuid,
                    userId: admin.user.id,
                    warehouseType,
                    source,
                    previousSource: 'marked_person',
                },
            });
        },
    );

    test.each([
        [WarehouseTypes.BIGQUERY, 'agent_sign_in'],
        [WarehouseTypes.DATABRICKS, 'agent_sign_in'],
        [WarehouseTypes.ATHENA, 'agent_sign_in'],
        [WarehouseTypes.DUCKDB, 'marked_person'],
        [WarehouseTypes.POSTGRES, 'agent_sign_in'],
        [WarehouseTypes.DUCKDB, 'ai_service_account'],
    ] as const)(
        'rejects %s source %s without writing',
        async (type, source) => {
            const {
                service,
                organizationRules,
                organizationSettings,
                analytics,
            } = setup();
            await expect(
                service.updateOrganizationRule(manager(), type, {
                    source,
                }),
            ).rejects.toBeInstanceOf(ParameterError);
            expect(organizationRules.set).not.toHaveBeenCalled();
            expect(analytics.track).not.toHaveBeenCalled();
            expect(organizationSettings.upsert).not.toHaveBeenCalled();
        },
    );

    test('rejects a non-manager', async () => {
        const { service, organizationRules, analytics } = setup();
        await expect(
            service.updateOrganizationRule(
                buildAccount(),
                WarehouseTypes.BIGQUERY,
                { source: 'ai_service_account' },
            ),
        ).rejects.toBeInstanceOf(ForbiddenError);
        expect(organizationRules.set).not.toHaveBeenCalled();
        expect(analytics.track).not.toHaveBeenCalled();
    });

    test.each(['get', 'legacy', 'rule'] as const)(
        'gates %s before reading or writing settings',
        async (method) => {
            const {
                service,
                flags,
                organizationSettings,
                organizationRules,
                analytics,
            } = setup();
            flags.get.mockResolvedValue({ enabled: false });
            const admin = manager();
            const actions = {
                get: () => service.getOrganizationSettings(admin),
                legacy: () =>
                    service.updateOrganizationSettings(admin, {
                        requireVerifiedAgentSessions: true,
                    }),
                rule: () =>
                    service.updateOrganizationRule(
                        admin,
                        WarehouseTypes.BIGQUERY,
                        { source: 'ai_service_account' },
                    ),
            };
            await expect(actions[method]()).rejects.toBeInstanceOf(
                FeatureNotEnabledError,
            );
            expect(organizationRules.set).not.toHaveBeenCalled();
            expect(analytics.track).not.toHaveBeenCalled();
            expect(organizationRules.list).not.toHaveBeenCalled();
            expect(organizationSettings.upsert).not.toHaveBeenCalled();
            expect(organizationSettings.get).not.toHaveBeenCalled();
        },
    );

    test.each([true, false])(
        'delegates legacy %s to the atomic settings adapter and returns its overview',
        async (required) => {
            const {
                service,
                organizationRules,
                organizationSettings,
                analytics,
            } = setup();
            const admin = manager();
            const rules: OrganizationAgentIdentityRule[] = [
                {
                    warehouseType: WarehouseTypes.SNOWFLAKE,
                    source: required ? 'agent_sign_in' : 'marked_person',
                    projectsMissingAiServiceAccount: null,
                },
                {
                    warehouseType: WarehouseTypes.BIGQUERY,
                    source: 'marked_person',
                    projectsMissingAiServiceAccount: null,
                },
            ];
            organizationRules.list.mockResolvedValue(rules);
            expect(
                await service.updateOrganizationSettings(admin, {
                    requireVerifiedAgentSessions: required,
                }),
            ).toEqual({
                requireVerifiedAgentSessions: required,
                snowflakeConfigured: true,
                rules,
            });
            expect(organizationSettings.upsert).toHaveBeenCalledWith(
                admin.organization.organizationUuid,
                { requireVerifiedAgentSessions: required },
            );
            expect(analytics.track).toHaveBeenCalledTimes(required ? 1 : 0);
        },
    );
    test('round 11 rule saves use transaction metadata and suppress the second event', async () => {
        const { service, organizationRules, analytics } = setup();
        const admin = manager();
        organizationRules.get.mockResolvedValue({ source: 'marked_person' });
        organizationRules.set
            .mockResolvedValueOnce({
                previousSource: 'ai_service_account',
                changed: true,
            } as never)
            .mockResolvedValueOnce({
                previousSource: 'marked_person',
                changed: false,
            } as never);
        await service.updateOrganizationRule(admin, WarehouseTypes.BIGQUERY, {
            source: 'marked_person',
        });
        await service.updateOrganizationRule(admin, WarehouseTypes.BIGQUERY, {
            source: 'marked_person',
        });
        expect(analytics.track).toHaveBeenCalledTimes(1);
        expect(analytics.track).toHaveBeenCalledWith(
            expect.objectContaining({
                properties: expect.objectContaining({
                    previousSource: 'ai_service_account',
                }),
            }),
        );
        expect(organizationRules.get).not.toHaveBeenCalled();
    });

    test('tracks the previous non-default rule after a successful update', async () => {
        const { service, organizationRules, analytics } = setup();
        const admin = manager();
        organizationRules.get.mockResolvedValue({
            source: 'ai_service_account',
        });
        organizationRules.set.mockImplementation(async () => {
            expect(analytics.track).not.toHaveBeenCalled();
            expect(organizationRules.get).not.toHaveBeenCalled();
            return { previousSource: 'ai_service_account', changed: true };
        });
        await service.updateOrganizationRule(admin, WarehouseTypes.BIGQUERY, {
            source: 'marked_person',
        });
        expect(analytics.track).toHaveBeenCalledTimes(1);
        expect(analytics.track).toHaveBeenCalledWith({
            event: 'agent_identity.rule_updated',
            userId: admin.user.id,
            properties: {
                organizationId: admin.organization.organizationUuid,
                userId: admin.user.id,
                warehouseType: WarehouseTypes.BIGQUERY,
                source: 'marked_person',
                previousSource: 'ai_service_account',
            },
        });
        expect(JSON.stringify(analytics.track.mock.calls)).not.toMatch(
            /saved-key|agent@example.com|keyfileContents|private_key|SELECT/,
        );
    });

    test('does not track a failed rule write', async () => {
        const { service, organizationRules, analytics } = setup();
        organizationRules.set.mockRejectedValue(new Error('write failed'));
        await expect(
            service.updateOrganizationRule(
                manager(),
                WarehouseTypes.SNOWFLAKE,
                { source: 'agent_sign_in' },
            ),
        ).rejects.toThrow('write failed');
        expect(analytics.track).not.toHaveBeenCalled();
    });
});

const bigquery: CreateWarehouseCredentials = {
    type: WarehouseTypes.BIGQUERY,
    project: 'current-project',
    dataset: 'current-dataset',
    timeoutSeconds: 0,
    priority: 'interactive',
    retries: 0,
    maximumBytesBilled: 0,
    location: 'EU',
    requireUserCredentials: true,
    allowUserCredentials: true,
    keyfileContents: {
        type: 'authorized_user',
        refresh_token: 'ordinary-token',
    },
};
const slot: AiServiceAccountSlot = {
    uuid: 'slot-row',
    identityUuid: 'slot-generation',
    projectUuid: 'project',
    warehouseConnectionUuid: null,
    kind: 'ai_service_account',
    scope: 'connection',
    warehouseType: WarehouseTypes.BIGQUERY,
    method: 'private_key',
    createdByUserUuid: 'admin',
    updatedByUserUuid: 'admin',
    credentialSubjectUserUuid: null,
    createdAt: new Date('2026-10-08T00:00:00Z'),
    updatedAt: new Date('2026-10-08T00:00:00Z'),
};
const secrets: AiServiceAccountSecrets = {
    type: WarehouseTypes.BIGQUERY,
    authenticationType: BigqueryAuthenticationType.PRIVATE_KEY,
    keyfileContents: {
        type: 'service_account',
        private_key: 'saved-key',
        client_email: 'agent@example.com',
    },
};
const actorCases = [
    { actor: 'person', isRegisteredUser: true, isServiceAccount: false },
    {
        actor: 'service_account',
        serviceAccountUuid: 'service-account',
        agentIdentity: buildAgentIdentityClaim({
            subject: { type: 'service_account', uuid: 'service-account' },
            surface: AgentActorSurface.IN_APP_AGENT,
            clientId: 'lightdash-chat',
        }),
        isRegisteredUser: false,
        isServiceAccount: true,
    },
    { actor: 'embed', isRegisteredUser: false, isServiceAccount: false },
] as const;
const sourceCases = [
    { source: 'marked_person', connection: snowflake },
    { source: 'agent_sign_in', connection: snowflake },
    { source: 'marked_person', connection: bigquery },
    { source: 'ai_service_account', connection: bigquery },
    { source: 'ai_service_account', connection: snowflake },
] as const;
const resolutionCases = actorCases.flatMap((actor) =>
    sourceCases.flatMap((source) =>
        ['present', 'missing', 'unreadable'].map((state) => {
            let identity:
                | 'marked_person'
                | 'connected_person'
                | 'ai_service_account' = 'marked_person';
            let reason: AiAccessRefusalReason | null = null;
            if (source.source !== 'marked_person') {
                if (actor.actor === 'embed') {
                    reason = AiAccessRefusalReason.EMBED_NOT_SUPPORTED;
                } else if (source.source === 'agent_sign_in') {
                    if (actor.actor === 'service_account') {
                        reason = AiAccessRefusalReason.SERVICE_ACCOUNT;
                    } else if (state === 'missing') {
                        reason = AiAccessRefusalReason.NEEDS_SIGN_IN;
                    } else {
                        identity = 'connected_person';
                        if (state === 'unreadable')
                            reason = AiAccessRefusalReason.PRINCIPAL_FAILED;
                    }
                } else if (state === 'missing') {
                    reason = AiAccessRefusalReason.AI_SERVICE_ACCOUNT_MISSING;
                } else {
                    identity = 'ai_service_account';
                    if (state === 'unreadable')
                        reason =
                            AiAccessRefusalReason.AI_SERVICE_ACCOUNT_INVALID;
                }
            }
            return { ...actor, ...source, state, identity, reason };
        }),
    ),
);

describe('per-type execution identity resolution', () => {
    test.each([
        [QueryExecutionContext.AI, false],
        [QueryExecutionContext.AI, true],
        [QueryExecutionContext.MCP_RUN_SQL, false],
        [QueryExecutionContext.MCP_RUN_SQL, true],
    ] as const)(
        'always refuses a missing slot in %s for service account=%s',
        async (context, isServiceAccount) => {
            const { service, organizationRules, analytics, slots } = setup();
            organizationRules.get.mockResolvedValue({
                source: 'ai_service_account',
            });
            const request = {
                ...args,
                connection: bigquery,
                context,
                isServiceAccount,
                isRegisteredUser: !isServiceAccount,
                serviceAccountUuid: isServiceAccount ? 'service-account' : null,
                agentIdentity: buildAgentIdentityClaim({
                    subject: {
                        type: isServiceAccount ? 'service_account' : 'user',
                        uuid: isServiceAccount ? 'service-account' : 'user',
                    },
                    surface: AgentActorSurface.IN_APP_AGENT,
                    clientId: 'lightdash-chat',
                }),
            };
            await expect(service.resolvePlan(request)).rejects.toMatchObject({
                refusal: {
                    reason: AiAccessRefusalReason.AI_SERVICE_ACCOUNT_MISSING,
                },
            });
            expect(analytics.track).toHaveBeenCalledTimes(1);
            expect(await service.getAiAccessForUser(request)).toMatchObject({
                requirementSource: 'organization',
                refusal: {
                    reason: AiAccessRefusalReason.AI_SERVICE_ACCOUNT_MISSING,
                },
            });
            expect(slots.getSecrets).toHaveBeenCalledTimes(1);
            expect(analytics.track).toHaveBeenCalledTimes(1);
        },
    );

    test.each(resolutionCases)(
        '$actor $connection.type $source state=$state',
        async (scenario) => {
            const {
                service,
                organizationRules,
                organizationSettings,
                slots,
                provider,
                analytics,
            } = setup();
            organizationRules.get.mockResolvedValue({
                source: scenario.source,
            });
            if (scenario.state !== 'missing') {
                slots.getSecrets.mockResolvedValue({
                    slot: { ...slot, warehouseType: scenario.connection.type },
                    secrets:
                        scenario.connection.type === WarehouseTypes.SNOWFLAKE
                            ? snowflakeSecrets
                            : secrets,
                });
                slots.getSlot.mockResolvedValue({
                    ...slot,
                    warehouseType: scenario.connection.type,
                });
            }
            if (scenario.state === 'unreadable') {
                slots.getSecrets.mockRejectedValue(
                    new Error('cannot decrypt saved-key'),
                );
                provider.probe.mockResolvedValue({
                    ok: false,
                    checkedAt: new Date(),
                    observed: {},
                    transient: false,
                    cause: null,
                    reason: AiSessionFailureReason.NOT_AGENT_SESSION,
                    message: 'inactive',
                });
            }
            if (scenario.state === 'missing') {
                provider.missingPrerequisite.mockResolvedValue(
                    AiAccessRefusalReason.NEEDS_SIGN_IN,
                );
                provider.mint.mockRejectedValue(
                    new AiAccessRefusedError(
                        AiAccessRefusalReason.NEEDS_SIGN_IN,
                    ),
                );
            }
            const request = { ...args, ...scenario };
            const execution = service.resolvePlan(request);
            if (scenario.reason) {
                await expect(execution).rejects.toMatchObject({
                    refusal: { reason: scenario.reason },
                });
            } else {
                await expect(execution).resolves.toMatchObject({
                    identity: scenario.identity,
                    audit: {
                        actorKind: scenario.isServiceAccount
                            ? 'service_account'
                            : 'person',
                    },
                });
            }
            const slotRefusal =
                scenario.reason ===
                    AiAccessRefusalReason.AI_SERVICE_ACCOUNT_MISSING ||
                scenario.reason ===
                    AiAccessRefusalReason.AI_SERVICE_ACCOUNT_INVALID;
            expect(analytics.track).toHaveBeenCalledTimes(
                scenario.reason ? 1 : 0,
            );
            if (slotRefusal)
                expect(analytics.track).toHaveBeenCalledExactlyOnceWith({
                    event: 'query.refused',
                    ...(scenario.actor === 'person'
                        ? { userId: 'user' }
                        : { anonymousId: LightdashAnalytics.anonymousId }),
                    properties: {
                        inheritedFromProjectUuid: null,
                        actor: {
                            surface: 'in_app_agent',
                            clientId: 'lightdash-chat',
                        },
                        organizationId: 'org',
                        projectId: 'project',
                        userId: scenario.actor === 'person' ? 'user' : null,
                        warehouseConnectionId: null,
                        surface: QuerySurface.APP,
                        warehouseType: scenario.connection.type,
                        reason: scenario.reason,
                    },
                });
            expect(organizationRules.get).toHaveBeenCalledWith(
                'org',
                scenario.connection.type,
                scenario.isServiceAccount ? 'service_account' : 'person',
            );
            expect(organizationSettings.get).not.toHaveBeenCalled();
            analytics.track.mockClear();
            if (scenario.reason)
                await expect(
                    service.resolvePlan({
                        ...request,
                        evaluation: { kind: 'diagnostic' },
                    }),
                ).rejects.toMatchObject({
                    refusal: { reason: scenario.reason },
                });
            else
                await service.resolvePlan({
                    ...request,
                    evaluation: { kind: 'diagnostic' },
                });
            expect(analytics.track).not.toHaveBeenCalled();
            expect(JSON.stringify(analytics.track.mock.calls)).not.toMatch(
                /saved-key|agent@example.com|keyfileContents|SELECT/,
            );
        },
    );

    test.each(resolutionCases)(
        'metadata access $actor $connection.type $source state=$state',
        async (scenario) => {
            const { service, organizationRules, slots, analytics, provider } =
                setup();
            organizationRules.get.mockResolvedValue({
                source: scenario.source,
            });
            slots.getSlot.mockResolvedValue(
                scenario.state === 'missing'
                    ? null
                    : { ...slot, warehouseType: scenario.connection.type },
            );
            slots.getSecrets.mockRejectedValue(new Error('must not decrypt'));
            if (scenario.state === 'missing')
                provider.missingPrerequisite.mockResolvedValue(
                    AiAccessRefusalReason.NEEDS_SIGN_IN,
                );
            const access = await service.getAiAccessForUser({
                ...args,
                ...scenario,
            });
            const expectedReason =
                scenario.reason ===
                    AiAccessRefusalReason.AI_SERVICE_ACCOUNT_INVALID ||
                scenario.reason === AiAccessRefusalReason.PRINCIPAL_FAILED
                    ? null
                    : scenario.reason;
            expect(access.source).toBe(scenario.source);
            expect(access.refusal?.reason ?? null).toBe(expectedReason);
            if (!expectedReason)
                expect(access.identity).toBe(scenario.identity);
            expect(slots.getSecrets).not.toHaveBeenCalled();
            expect(provider.mint).not.toHaveBeenCalled();
            expect(provider.probe).not.toHaveBeenCalled();
            expect(analytics.track).not.toHaveBeenCalled();
        },
    );

    test('overlays only slot authentication on the current connection', async () => {
        const { service, organizationRules, slots } = setup();
        organizationRules.get.mockResolvedValue({
            source: 'ai_service_account',
        });
        slots.getSecrets.mockResolvedValue({ slot, secrets });
        const resolved = await service.resolvePlan({
            ...args,
            connection: bigquery,
            warehouseConnectionUuid: 'extra',
        });
        expect(slots.getSecrets).toHaveBeenCalledExactlyOnceWith(
            'project',
            'extra',
            true,
        );
        expect(resolved).toMatchObject({
            identity: 'ai_service_account',
            identityUuid: slot.identityUuid,
            credentialUuid: slot.uuid,
            credentials: {
                ...bigquery,
                ...secrets,
                requireUserCredentials: false,
                allowUserCredentials: false,
            },
            audit: {
                actorKind: 'person',
                personUuid: 'user',
                userUuid: 'user',
            },
        });
        expect(resolved).toMatchObject({
            assurances: [
                { kind: 'agent_marker' },
                { kind: 'result_cache_off' },
            ],
        });
    });

    test.each(['marked_person', 'agent_sign_in'] as const)(
        'connect prompt reads the person Snowflake rule: %s',
        async (source) => {
            const {
                service,
                organizationRules,
                organizationSettings,
                provider,
            } = setup();
            organizationRules.get.mockResolvedValue({ source });
            provider.missingPrerequisite.mockResolvedValue(
                AiAccessRefusalReason.SIGN_IN_EXPIRED,
            );
            expect(
                await service.getAgentConnectPrompt({
                    ...sessionUser,
                    organizationUuid: 'org',
                    userUuid: 'user',
                    ability: viewer.user.ability,
                }),
            ).toEqual(
                source === 'agent_sign_in'
                    ? {
                          required: true,
                          reason: 'sign_in_expired',
                          projectUuid: 'project',
                      }
                    : { required: false },
            );
            expect(organizationRules.get).toHaveBeenCalledExactlyOnceWith(
                'org',
                WarehouseTypes.SNOWFLAKE,
                'person',
            );
            expect(organizationSettings.get).not.toHaveBeenCalled();
        },
    );

    test.each(
        [
            AiAccessRefusalReason.AI_SERVICE_ACCOUNT_MISSING,
            AiAccessRefusalReason.AI_SERVICE_ACCOUNT_INVALID,
        ].flatMap((reason) =>
            ['Finance', null].map((projectName) => ({ reason, projectName })),
        ),
    )(
        'uses the refused project in $reason copy and settings with name $projectName',
        async ({ reason, projectName }) => {
            const { service, organizationRules, slots, projects } = setup();
            projects.getSummary.mockResolvedValue({
                organizationUuid: 'org',
                name: projectName,
            });
            organizationRules.get.mockResolvedValue({
                source: 'ai_service_account',
            });
            if (reason === AiAccessRefusalReason.AI_SERVICE_ACCOUNT_INVALID)
                slots.getSecrets.mockRejectedValue(
                    new Error('invalid credentials'),
                );
            await expect(
                service.resolvePlan({
                    ...args,
                    projectUuid: 'refused-project',
                    connection: bigquery,
                }),
            ).rejects.toMatchObject({
                refusal: {
                    settingsUrl:
                        '/generalSettings/projectManagement/refused-project/agentIdentity',
                    message:
                        reason ===
                        AiAccessRefusalReason.AI_SERVICE_ACCOUNT_MISSING
                            ? `Agents can't run on ${projectName ?? 'this project'} yet. It needs a shared agent account. A project admin can add one in Agent identity.`
                            : `Agents can't run on ${projectName ?? 'this project'} right now. Its shared agent account failed to sign in. A project admin can check it in Agent identity.`,
                },
            });
            expect(projects.getSummary).toHaveBeenCalledWith('refused-project');
        },
    );

    test('keeps the refusal when the project name lookup fails', async () => {
        const { service, organizationRules, projects } = setup();
        projects.getSummary.mockRejectedValue(new Error('database down'));
        organizationRules.get.mockResolvedValue({
            source: 'ai_service_account',
        });
        await expect(
            service.resolvePlan({
                ...args,
                projectUuid: 'refused-project',
                connection: bigquery,
            }),
        ).rejects.toMatchObject({
            refusal: {
                reason: AiAccessRefusalReason.AI_SERVICE_ACCOUNT_INVALID,
                settingsUrl:
                    '/generalSettings/projectManagement/refused-project/agentIdentity',
                message:
                    "Agents can't run on this project right now. Its shared agent account failed to sign in. A project admin can check it in Agent identity.",
            },
        });
    });

    test('keeps principal failures on organization agent settings', async () => {
        const { service, provider } = setup();
        provider.mint.mockRejectedValue(
            new AiAccessRefusedError(AiAccessRefusalReason.PRINCIPAL_FAILED),
        );
        await expect(
            service.resolvePlan({ ...args, connection: snowflake }),
        ).rejects.toMatchObject({
            refusal: { settingsUrl: '/generalSettings/agentIdentity' },
        });
    });

    test.each(
        [QuerySurface.APP, QuerySurface.MCP].flatMap((surface) =>
            [
                AiAccessRefusalReason.AI_SERVICE_ACCOUNT_MISSING,
                AiAccessRefusalReason.AI_SERVICE_ACCOUNT_INVALID,
            ].map((reason) => ({ surface, reason })),
        ),
    )(
        'slot refusal $reason on $surface has one event and admin URLs',
        async ({ reason, surface }) => {
            const { service, organizationRules, slots, analytics } = setup();
            organizationRules.get.mockResolvedValue({
                source: 'ai_service_account',
            });
            if (reason === AiAccessRefusalReason.AI_SERVICE_ACCOUNT_INVALID)
                slots.getSecrets.mockRejectedValue(new Error('saved-key'));
            await expect(
                service.resolvePlan({
                    ...args,
                    connection: bigquery,
                    evaluation: { kind: 'query', surface },
                    agentIdentity: buildAgentIdentityClaim({
                        subject: { type: 'user', uuid: args.userUuid },
                        surface:
                            surface === QuerySurface.MCP
                                ? AgentActorSurface.MCP
                                : AgentActorSurface.IN_APP_AGENT,
                        clientId:
                            surface === QuerySurface.MCP
                                ? null
                                : 'lightdash-chat',
                    }),
                }),
            ).rejects.toMatchObject({
                refusal: {
                    reason,
                    action: 'ask_admin',
                    settingsUrl:
                        '/generalSettings/projectManagement/project/agentIdentity',
                    connectUrl: null,
                },
            });
            expect(analytics.track).toHaveBeenCalledExactlyOnceWith({
                event: 'query.refused',
                userId: 'user',
                properties: {
                    inheritedFromProjectUuid: null,
                    organizationId: 'org',
                    projectId: 'project',
                    userId: 'user',
                    warehouseConnectionId: null,
                    surface,
                    actor:
                        surface === QuerySurface.MCP
                            ? { surface: 'mcp', clientId: null }
                            : {
                                  surface: 'in_app_agent',
                                  clientId: 'lightdash-chat',
                              },
                    warehouseType: WarehouseTypes.BIGQUERY,
                    reason,
                },
            });
            expect(JSON.stringify(analytics.track.mock.calls)).not.toMatch(
                /saved-key|agent@example.com|keyfileContents|SELECT/,
            );
        },
    );

    test.each([false, true])(
        'checks slot generation after replacement, composed=%s',
        async (composed) => {
            const {
                service,
                organizationRules,
                slots,
                projects,
                historyModel,
                analytics,
            } = setup();
            organizationRules.get.mockResolvedValue({
                source: 'ai_service_account',
            });
            slots.getSecrets.mockResolvedValue({ slot, secrets });
            projects.getWarehouseCredentialsForBinding.mockResolvedValue(
                bigquery,
            );
            const history = {
                queryUuid: 'query',
                status: QueryHistoryStatus.READY,
                requestParameters: {
                    aiSignInCredentialUuid: slot.identityUuid,
                    resultProducer: agentProducer(slot.identityUuid, null, {
                        uuid: slot.uuid,
                        sourceProjectUuid: 'project',
                    }),
                },
            } as QueryHistory;
            if (composed) {
                historyModel.getDuckdbExecution.mockImplementation(
                    async (uuid) =>
                        uuid === 'query'
                            ? { references: { source: 'source' } }
                            : null,
                );
                historyModel.get.mockResolvedValue({
                    ...history,
                    queryUuid: 'source',
                });
            }
            await expect(
                readAgentResults(service, account, 'project', history),
            ).resolves.toMatchObject({
                identity: 'ai_service_account',
                identityUuid: slot.identityUuid,
            });
            slots.getSecrets.mockResolvedValue({
                slot: { ...slot, identityUuid: 'replacement-generation' },
                secrets,
            });
            await expect(
                readAgentResults(service, account, 'project', history),
            ).rejects.toMatchObject({
                refusal: {
                    reason: AiAccessRefusalReason.RESULT_NOT_AGENT_PRODUCED,
                },
            });
            expect(analytics.track).not.toHaveBeenCalled();
            slots.getSecrets.mockRejectedValue(new Error('cannot decrypt'));
            await expect(
                readAgentResults(service, account, 'project', history),
            ).rejects.toMatchObject({
                refusal: {
                    reason: AiAccessRefusalReason.AI_SERVICE_ACCOUNT_INVALID,
                },
            });
            expect(analytics.track).not.toHaveBeenCalled();
        },
    );
});

describe('slot result composition and identity validation', () => {
    test('refuses a composition of valid but different slot generations', async () => {
        const {
            service,
            organizationRules,
            slots,
            projects,
            connections,
            historyModel,
            analytics,
        } = setup();
        organizationRules.get.mockResolvedValue({
            source: 'ai_service_account',
        });
        projects.getWarehouseCredentialsForBinding.mockResolvedValue(bigquery);
        connections.getCredentials.mockResolvedValue(bigquery);
        slots.getSecrets
            .mockResolvedValueOnce({ slot, secrets })
            .mockResolvedValueOnce({
                slot: { ...slot, identityUuid: 'other-generation' },
                secrets,
            });
        historyModel.getDuckdbExecution.mockImplementation(async (uuid) =>
            uuid === 'composed' ? { references: { source: 'source' } } : null,
        );
        historyModel.get.mockResolvedValue({
            queryUuid: 'source',
            status: QueryHistoryStatus.READY,
            warehouseConnectionUuid: 'extra',
            requestParameters: { aiSignInCredentialUuid: 'other-generation' },
        });
        await expect(
            readAgentResults(service, account, 'project', {
                queryUuid: 'composed',
                status: QueryHistoryStatus.READY,
                requestParameters: {
                    aiSignInCredentialUuid: slot.identityUuid,
                    resultProducer: agentProducer(slot.identityUuid, null, {
                        uuid: slot.uuid,
                        sourceProjectUuid: 'project',
                    }),
                },
            } as QueryHistory),
        ).rejects.toMatchObject({
            refusal: {
                reason: AiAccessRefusalReason.RESULT_NOT_AGENT_PRODUCED,
            },
        });
        expect(analytics.track).not.toHaveBeenCalled();
    });

    test.each([
        AiAccessRefusalReason.NEEDS_SIGN_IN,
        AiAccessRefusalReason.SIGN_IN_EXPIRED,
    ])('refuses an unavailable agent sign-in: %s', async (reason) => {
        const { service, provider, analytics } = setup();
        provider.missingPrerequisite.mockResolvedValue(reason);
        provider.mint.mockRejectedValue(new AiAccessRefusedError(reason));
        await expect(
            service.resolvePlan({ ...args, connection: snowflake }),
        ).rejects.toMatchObject({ refusal: { reason } });
        expect(
            await service.getAiAccessForUser({
                ...args,
                connection: snowflake,
            }),
        ).toMatchObject({
            requirementSource: 'organization',
            source: 'agent_sign_in',
            refusal: { reason },
        });
        expect(
            analytics.track.mock.calls.filter(
                ([event]) => event.event === 'query.refused',
            ),
        ).toHaveLength(1);
    });

    test.each([
        {
            connection: bigquery,
            method: BigqueryAuthenticationType.PRIVATE_KEY,
        },
        {
            connection: snowflake,
            method: SnowflakeAuthenticationType.PRIVATE_KEY,
        },
        {
            connection: {
                type: WarehouseTypes.DATABRICKS,
                serverHostName: 'workspace.example.com',
                httpPath: '/sql/warehouse',
                database: 'schema',
            } satisfies CreateWarehouseCredentials,
            method: DatabricksAuthenticationType.OAUTH_M2M,
        },
        {
            connection: athenaConnection,
            method: athenaSecrets.authenticationType,
        },
    ] as const)(
        'accepts supported metadata for $connection.type with $method',
        async ({ connection: warehouseConnection, method }) => {
            const { service, organizationRules, slots, analytics } = setup();
            organizationRules.get.mockResolvedValue({
                source: 'ai_service_account',
            });
            slots.getSlot.mockResolvedValue({
                ...slot,
                warehouseType: warehouseConnection.type,
                method,
            });
            expect(
                await service.getAiAccessForUser({
                    ...args,
                    connection: warehouseConnection,
                }),
            ).toMatchObject({
                enabled: true,
                identity: 'ai_service_account',
                source: 'ai_service_account',
                principalKind: 'service_account',
                refusal: null,
            });
            expect(slots.getSlot).toHaveBeenCalledExactlyOnceWith(
                args.projectUuid,
                args.warehouseConnectionUuid,
            );
            expect(slots.getSecrets).not.toHaveBeenCalled();
            expect(analytics.track).not.toHaveBeenCalled();
        },
    );

    test.each([
        {
            reason: 'unsupported method',
            warehouseType: WarehouseTypes.BIGQUERY,
            method: DatabricksAuthenticationType.OAUTH_M2M,
        },
        {
            reason: 'mismatched warehouse',
            warehouseType: WarehouseTypes.SNOWFLAKE,
            method: SnowflakeAuthenticationType.PRIVATE_KEY,
        },
    ] as const)(
        'reports invalid metadata for $reason without decrypting or emitting execution analytics',
        async ({ warehouseType, method }) => {
            const { service, organizationRules, slots, analytics } = setup();
            organizationRules.get.mockResolvedValue({
                source: 'ai_service_account',
            });
            slots.getSlot.mockResolvedValue({ ...slot, warehouseType, method });
            expect(
                await service.getAiAccessForUser({
                    ...args,
                    connection: bigquery,
                }),
            ).toMatchObject({
                identity: 'ai_service_account',
                source: 'ai_service_account',
                principalKind: 'service_account',
                refusal: {
                    reason: AiAccessRefusalReason.AI_SERVICE_ACCOUNT_INVALID,
                },
            });
            expect(slots.getSecrets).not.toHaveBeenCalled();
            expect(analytics.track).not.toHaveBeenCalled();
        },
    );
});

describe('bounded stored result lineage', () => {
    const buildGraph = (edges: Record<string, string[]>) => {
        const built = setup();
        const rows = Object.fromEntries(
            Object.keys(edges).map((queryUuid) => [
                queryUuid,
                {
                    queryUuid,
                    organizationUuid: 'org',
                    context: QueryExecutionContext.COMPOSE_SQL_RUNNER,
                    status: QueryHistoryStatus.READY,
                    requestParameters: { resultProducer: agentProducer() },
                } as QueryHistory,
            ]),
        );
        const execution = (uuid: string) => ({
            references: Object.fromEntries(
                edges[uuid].map((source, i) => [`source_${i}`, source]),
            ),
        });
        built.historyModel.get.mockImplementation(
            async (uuid: string) => rows[uuid],
        );
        built.historyModel.getDuckdbExecution.mockImplementation(
            async (uuid: string) => execution(uuid),
        );
        const batch = vi.fn(async (uuids: string[]) =>
            uuids.map((uuid) => ({
                queryHistory: rows[uuid],
                execution: execution(uuid),
            })),
        );
        Object.assign(built.historyModel, {
            getManyWithDuckdbExecutions: batch,
        });
        const logger = { warn: vi.fn(), debug: vi.fn(), info: vi.fn() };
        Object.assign(built.service, { logger });
        return { ...built, rows, batch, logger };
    };

    test.each(['deep', 'cycle', 'missing'] as const)(
        'flag-off ordinary reads and batches do not traverse a %s lineage',
        async (kind) => {
            const edges: Record<string, string[]> = { root: ['node-0'] };
            for (let i = 0; i < 60; i += 1)
                edges[`node-${i}`] = i === 59 ? [] : [`node-${i + 1}`];
            if (kind === 'cycle') edges.root = ['root'];
            const f = buildGraph(edges);
            f.flags.get.mockResolvedValue({ enabled: false });
            if (kind === 'missing')
                f.batch.mockRejectedValue(
                    new NotFoundError('missing ancestor'),
                );
            const reader = {
                kind: 'person' as const,
                authMethod: 'session' as const,
            };
            await expect(
                f.service.assertCanReadResults(
                    account,
                    'project',
                    f.rows.root,
                    { reader },
                ),
            ).resolves.toBeNull();
            await expect(
                f.service.assertCanReadResultsForQueries(
                    account,
                    'project',
                    [{ queryHistory: f.rows.root, agentProducedOnly: false }],
                    { kind: 'result_read' },
                    undefined,
                    null,
                    { reader },
                ),
            ).resolves.toEqual(new Map());
            expect(f.batch).not.toHaveBeenCalled();
            expect(f.historyModel.getDuckdbExecution).not.toHaveBeenCalled();
            expect(f.historyModel.get).not.toHaveBeenCalled();
        },
    );

    test.each(
        [
            {
                surface: QuerySurface.MCP,
                actor: {
                    surface: AgentActorSurface.MCP,
                    clientId: 'oauth-client',
                },
            },
            {
                surface: QuerySurface.API,
                actor: {
                    surface: AgentActorSurface.AI_SUMMARY,
                    clientId: 'lightdash-ai-summary',
                },
            },
            {
                surface: QuerySurface.APP,
                actor: {
                    surface: AgentActorSurface.IN_APP_AGENT,
                    clientId: 'lightdash-chat',
                },
            },
        ].flatMap((scenario) =>
            ['sign_in', 'stale_root', 'stale_source'].map((refusalPath) => ({
                ...scenario,
                refusalPath,
            })),
        ),
    )(
        'attributes $refusalPath compose refusals to the current $actor.surface actor',
        async ({ surface, actor, refusalPath }) => {
            const {
                service,
                rows,
                provider,
                projects,
                analytics,
                flags,
                connections,
            } = buildGraph({ root: ['source'], source: [] });
            projects.getWarehouseCredentialsForBinding.mockResolvedValue(
                snowflake,
            );
            if (refusalPath === 'sign_in') {
                provider.mint.mockRejectedValue(
                    new AiAccessRefusedError(
                        AiAccessRefusalReason.NEEDS_SIGN_IN,
                    ),
                );
            } else if (refusalPath === 'stale_source') {
                rows.root.warehouseConnectionUuid = 'root-connection';
                connections.getCredentials.mockResolvedValue(connection);
                rows.source.requestParameters = {
                    sql: 'SELECT 1',
                    aiSignInCredentialUuid: 'agent-credential',
                };
            }
            rows.source.agentIdentity = buildAgentIdentityClaim({
                subject: { type: 'user', uuid: 'source-user' },
                surface: AgentActorSurface.IN_APP_AGENT,
                clientId: 'lightdash-chat',
            });
            const submittingAccount = {
                ...account,
                authentication: {
                    type: 'oauth' as const,
                    clientId: 'oauth-client',
                    source: 'test-token',
                    token: 'test-token',
                    scopes: [],
                    agentConnectionGrant: null,
                },
            };
            const submit = () =>
                service.assertCanReadResultsForQueries(
                    submittingAccount,
                    'project',
                    [{ queryHistory: rows.root, agentProducedOnly: false }],
                    { kind: 'query', surface },
                    undefined,
                    QueryExecutionContext.AI,
                );
            const result = agentExecutionContext.run(
                createAgentExecutionContext({
                    account: submittingAccount,
                    ...actor,
                    agentUuid: 'test-agent',
                    agentIdentityEnabled: true,
                }),
                submit,
            );
            await expect(result).rejects.toMatchObject({
                refusal: {
                    reason:
                        refusalPath === 'sign_in'
                            ? AiAccessRefusalReason.NEEDS_SIGN_IN
                            : AiAccessRefusalReason.RESULT_NOT_AGENT_PRODUCED,
                },
            });
            expect(analytics.track).toHaveBeenCalledWith(
                expect.objectContaining({
                    event: 'query.refused',
                    properties: expect.objectContaining({
                        actor: expect.objectContaining(actor),
                    }),
                }),
            );
            expect(
                (flags.get.mock.calls as unknown[][]).filter(
                    (call) =>
                        (call[0] as { featureFlagId?: string } | undefined)
                            ?.featureFlagId === FeatureFlags.AgentIdentity,
                ),
            ).toHaveLength(1);
        },
    );

    test('refuses a mixed-actor lineage instead of adopting the stored actor', async () => {
        const { service, rows, batch } = buildGraph({
            root: ['chat', 'mcp'],
            chat: [],
            mcp: [],
        });
        const info = vi
            .spyOn(service['logger'], 'info')
            .mockImplementation(() => service['logger']);
        rows.chat.agentIdentity = buildAgentIdentityClaim({
            subject: { type: 'user', uuid: 'chat-user' },
            surface: AgentActorSurface.IN_APP_AGENT,
            clientId: 'lightdash-chat',
        });
        rows.mcp.agentIdentity = buildAgentIdentityClaim({
            subject: { type: 'service_account', uuid: 'service-account' },
            surface: AgentActorSurface.MCP,
            clientId: null,
        });
        rows.root.agentIdentity = buildAgentIdentityClaim({
            subject: { type: 'user', uuid: 'composer-user' },
            surface: AgentActorSurface.SLACK_AGENT,
            clientId: 'A123',
        });
        for (const row of Object.values(rows)) {
            row.requestParameters.resultProducer = {
                ...agentProducer(),
                agentIdentity: row.agentIdentity,
            };
        }
        await expect(
            readAgentResults(service, account, 'project', rows.root),
        ).rejects.toBeInstanceOf(AiAccessRefusedError);
        expect(batch).toHaveBeenCalledOnce();
        info.mockRestore();
    });

    test.each([
        'missing_identity',
        'credential_generation_mismatch',
        'source_generation_mismatch',
    ] as const)(
        'logs the refused lineage node for %s without result data',
        async (reason) => {
            const f = buildGraph({ root: ['source'], source: [] });
            f.organizationRules.get.mockResolvedValue({
                source: 'ai_service_account',
            });
            f.projects.getWarehouseCredentialsForBinding.mockResolvedValue(
                bigquery,
            );
            f.connections.getCredentials.mockResolvedValue(bigquery);
            f.slots.getSecrets.mockResolvedValue({ slot, secrets });
            f.rows.root.requestParameters = {
                aiSignInCredentialUuid: slot.identityUuid,
                sql: 'SELECT secret_column FROM private_table',
            };
            f.rows.source.requestParameters = {
                aiSignInCredentialUuid: slot.identityUuid,
                sql: 'SELECT secret_column FROM private_table',
            };
            if (reason === 'missing_identity')
                f.slots.getSecrets.mockResolvedValue(null);
            if (reason === 'credential_generation_mismatch')
                f.rows.source.requestParameters.aiSignInCredentialUuid =
                    'old-generation';
            if (reason === 'source_generation_mismatch') {
                f.rows.source.warehouseConnectionUuid = 'extra';
                f.rows.source.requestParameters.aiSignInCredentialUuid =
                    'other-generation';
                f.slots.getSecrets
                    .mockResolvedValueOnce({ slot, secrets })
                    .mockResolvedValueOnce({
                        slot: { ...slot, identityUuid: 'other-generation' },
                        secrets,
                    });
            }
            await expect(
                readAgentResults(f.service, account, 'project', f.rows.root),
            ).rejects.toBeInstanceOf(AiAccessRefusedError);
            expect(f.logger.warn).toHaveBeenCalledWith(
                'Agent result lineage refused',
                {
                    queryUuid: 'root',
                    refusedNode:
                        reason === 'credential_generation_mismatch'
                            ? 'source'
                            : 'root',
                    reason:
                        reason === 'missing_identity'
                            ? AiAccessRefusalReason.AI_SERVICE_ACCOUNT_MISSING
                            : reason,
                },
            );
            expect(
                JSON.stringify(
                    Object.values(f.logger).map((mock) => mock.mock.calls),
                ),
            ).not.toMatch(
                /saved-key|agent@example.com|secret_column|private_table/,
            );
        },
    );

    test.each([
        { error: new NotFoundError('missing'), reason: 'ancestor_not_found' },
        {
            error: new ForbiddenError('forbidden'),
            reason: 'ancestor_forbidden',
        },
    ])(
        'logs $reason and preserves the original exception',
        async ({ error, reason }) => {
            const f = buildGraph({ root: ['source'], source: [] });
            f.batch.mockRejectedValue(error);
            await expect(
                readAgentResults(f.service, account, 'project', f.rows.root),
            ).rejects.toBe(error);
            expect(f.logger.warn).toHaveBeenCalledExactlyOnceWith(
                'Agent result lineage refused',
                {
                    queryUuid: 'root',
                    refusedNode: 'source',
                    reason,
                },
            );
        },
    );

    test('logs the missing ancestor identified by the batch lookup', async () => {
        const f = buildGraph({
            root: ['first', 'second'],
            first: [],
            second: [],
        });
        const error = new NotFoundError(
            'Query second not found for project project',
        );
        f.batch.mockRejectedValue(error);
        await expect(
            readAgentResults(f.service, account, 'project', f.rows.root),
        ).rejects.toBe(error);
        expect(f.logger.warn).toHaveBeenCalledExactlyOnceWith(
            'Agent result lineage refused',
            {
                queryUuid: 'root',
                refusedNode: 'second',
                reason: 'ancestor_not_found',
            },
        );
    });

    test('uses the root when a failed batch does not identify the ancestor', async () => {
        const f = buildGraph({
            root: ['first', 'second'],
            first: [],
            second: [],
        });
        const error = new ForbiddenError();
        f.batch.mockRejectedValue(error);
        await expect(
            readAgentResults(f.service, account, 'project', f.rows.root),
        ).rejects.toBe(error);
        expect(f.logger.warn).toHaveBeenCalledExactlyOnceWith(
            'Agent result lineage refused',
            {
                queryUuid: 'root',
                refusedNode: 'root',
                reason: 'ancestor_forbidden',
            },
        );
    });

    test.each([new NotFoundError('missing'), new ForbiddenError()])(
        'logs a root execution lookup failure: %s',
        async (error) => {
            const f = buildGraph({ root: [] });
            f.historyModel.getDuckdbExecution.mockRejectedValue(error);
            await expect(
                readAgentResults(f.service, account, 'project', f.rows.root),
            ).rejects.toBe(error);
            expect(f.logger.warn).toHaveBeenCalledExactlyOnceWith(
                'Agent result lineage refused',
                {
                    queryUuid: 'root',
                    refusedNode: 'root',
                    reason:
                        error instanceof NotFoundError
                            ? 'ancestor_not_found'
                            : 'ancestor_forbidden',
                },
            );
        },
    );

    test.each([new NotFoundError('missing'), new ForbiddenError()])(
        'logs an unavailable ancestor connection: %s',
        async (error) => {
            const f = buildGraph({ root: ['source'], source: [] });
            f.rows.source.warehouseConnectionUuid = 'extra';
            f.connections.getCredentials.mockRejectedValue(error);
            await expect(
                readAgentResults(f.service, account, 'project', f.rows.root),
            ).rejects.toBe(error);
            expect(f.logger.warn).toHaveBeenCalledExactlyOnceWith(
                'Agent result lineage refused',
                {
                    queryUuid: 'root',
                    refusedNode: 'source',
                    reason: 'connection_unavailable',
                },
            );
        },
    );

    test.each(['batch', 'execution', 'connection'] as const)(
        'does not label an unexpected %s failure as a lineage refusal',
        async (lookup) => {
            const f = buildGraph({ root: ['source'], source: [] });
            const error = new TypeError('programming error');
            if (lookup === 'batch') f.batch.mockRejectedValue(error);
            if (lookup === 'execution')
                f.historyModel.getDuckdbExecution.mockRejectedValue(error);
            if (lookup === 'connection')
                f.projects.getWarehouseCredentialsForBinding.mockRejectedValue(
                    error,
                );
            await expect(
                readAgentResults(f.service, account, 'project', f.rows.root),
            ).rejects.toBe(error);
            expect(f.logger.warn).not.toHaveBeenCalled();
        },
    );

    test.each([true, false])(
        'connection results refuse a person with identity enabled=%s even with producer checks off',
        async (enabled) => {
            const f = buildGraph({ root: [] });
            f.flags.get.mockResolvedValue({ enabled });
            const claim = buildAgentIdentityClaim({
                subject: { type: 'user', uuid: account.user.id },
                surface: AgentActorSurface.CLI,
                clientId: 'lightdash-cli',
                agentConnectionGrant: { grantUuid: 'connection', revision: 1 },
            });
            f.rows.root.agentIdentity = claim;
            f.rows.root.requestParameters.resultProducer!.agentIdentity = claim;
            Object.assign(f.service, {
                lightdashConfig: {
                    ...lightdashConfigMock,
                    ai: {
                        ...lightdashConfigMock.ai,
                        agentResultIdentityCheckEnabled: false,
                    },
                },
            });
            const deliver = vi.fn();
            await expect(
                f.service
                    .assertCanReadResults(account, 'project', f.rows.root)
                    .then(deliver),
            ).rejects.toThrow();
            expect(deliver).not.toHaveBeenCalled();
        },
    );

    test('flag off skips lineage for an ordinary root', async () => {
        const { service, flags, historyModel, rows, batch, logger } =
            buildGraph({
                root: ['source'],
                source: [],
            });
        flags.get.mockResolvedValue({ enabled: false });
        rows.root.requestParameters = {
            sql: 'SELECT * FROM source',
            references: { source: 'source' },
        };
        await expect(
            readAgentResults(service, account, 'project', rows.root),
        ).resolves.toBeNull();
        expect(historyModel.get).not.toHaveBeenCalled();
        expect(historyModel.getDuckdbExecution).not.toHaveBeenCalled();
        expect(batch).not.toHaveBeenCalled();
        expect(flags.get).toHaveBeenCalledOnce();
        expect(logger.warn).not.toHaveBeenCalled();
    });

    test.each([1, 2])(
        'a 20-node DAG reads lineage once and resolves plans once per connection (%s connections)',
        async (connectionCount) => {
            const edges = Object.fromEntries(
                Array.from({ length: 20 }, (_, i) => [
                    String(i),
                    [i - 1, i - 2].filter((n) => n >= 0).map(String),
                ]),
            );
            const {
                service,
                flags,
                historyModel,
                rows,
                batch,
                organizationRules,
                slots,
                projects,
                connections,
            } = buildGraph(edges);
            organizationRules.get.mockResolvedValue({
                source: 'ai_service_account',
            });
            slots.getSecrets.mockResolvedValue({ slot, secrets });
            projects.getWarehouseCredentialsForBinding.mockResolvedValue(
                bigquery,
            );
            connections.getCredentials.mockResolvedValue(bigquery);
            const defaultConnectionReads = vi.spyOn(
                projects,
                'getWarehouseCredentialsForBinding',
            );
            const additionalConnectionReads = vi.spyOn(
                connections,
                'getCredentials',
            );
            const secretReads = vi.spyOn(slots, 'getSecrets');
            for (const row of Object.values(rows)) {
                row.warehouseConnectionUuid =
                    connectionCount === 2 && Number(row.queryUuid) % 2 === 1
                        ? 'additional-connection'
                        : null;
                row.context = QueryExecutionContext.AI;
                row.requestParameters = {
                    ...row.requestParameters,
                    aiSignInCredentialUuid: slot.identityUuid,
                    resultProducer: agentProducer(
                        slot.identityUuid,
                        row.warehouseConnectionUuid,
                        { uuid: slot.uuid, sourceProjectUuid: 'project' },
                    ),
                };
            }
            await readAgentResults(service, account, 'project', rows['19']);
            const rowReads = [
                ...historyModel.get.mock.calls.map(([uuid]) => uuid),
                ...batch.mock.calls.flatMap(([uuids]) => uuids),
            ];
            const specReads = [
                ...historyModel.getDuckdbExecution.mock.calls.map(
                    ([uuid]) => uuid,
                ),
                ...batch.mock.calls.flatMap(([uuids]) => uuids),
            ];
            for (let i = 0; i < 19; i += 1) {
                expect(
                    rowReads.filter((uuid) => uuid === String(i)),
                ).toHaveLength(1);
            }
            for (let i = 0; i < 20; i += 1) {
                expect(
                    specReads.filter((uuid) => uuid === String(i)),
                ).toHaveLength(1);
            }
            expect(flags.get).toHaveBeenCalledOnce();
            expect(defaultConnectionReads).toHaveBeenCalledOnce();
            expect(additionalConnectionReads).toHaveBeenCalledTimes(
                connectionCount - 1,
            );
            expect(secretReads).toHaveBeenCalledTimes(connectionCount);
            expect(secretReads).toHaveBeenCalledWith('project', null, true);
            if (connectionCount === 2) {
                expect(secretReads).toHaveBeenCalledWith(
                    'project',
                    'additional-connection',
                    true,
                );
            }
        },
    );

    test.each(['nodes', 'depth'] as const)(
        'refuses lineage beyond the %s cap with a typed refusal',
        async (cap) => {
            const edges =
                cap === 'nodes'
                    ? {
                          root: Array.from({ length: 500 }, (_, i) =>
                              String(i),
                          ),
                          ...Object.fromEntries(
                              Array.from({ length: 500 }, (_, i) => [
                                  String(i),
                                  [],
                              ]),
                          ),
                      }
                    : {
                          root: ['0'],
                          ...Object.fromEntries(
                              Array.from({ length: 51 }, (_, i) => [
                                  String(i),
                                  i === 50 ? [] : [String(i + 1)],
                              ]),
                          ),
                      };
            const { service, historyModel, rows, batch, logger } =
                buildGraph(edges);
            rows.root.requestParameters = {
                sql: 'SELECT secret_column FROM private_table',
            };
            const read = readAgentResults(
                service,
                account,
                'project',
                rows.root,
            );
            await expect(read).rejects.toBeInstanceOf(AiAccessRefusedError);
            await expect(read).rejects.toMatchObject({
                refusal: {
                    reason: AiAccessRefusalReason.RESULT_NOT_AGENT_PRODUCED,
                },
            });
            const rowReads =
                historyModel.get.mock.calls.length +
                batch.mock.calls.reduce(
                    (count, [uuids]) => count + uuids.length,
                    0,
                );
            expect(rowReads).toBe(cap === 'nodes' ? 0 : 50);
            expect(logger.warn).toHaveBeenCalledExactlyOnceWith(
                'Agent result lineage refused',
                {
                    queryUuid: 'root',
                    refusedNode: cap === 'nodes' ? '499' : '50',
                    reason: cap === 'nodes' ? 'size_limit' : 'depth_limit',
                    depth: cap === 'nodes' ? 1 : 51,
                    size: cap === 'nodes' ? 501 : 52,
                    maxDepth: 50,
                    maxNodes: 500,
                },
            );
            expect(
                JSON.stringify(
                    Object.values(logger).map((mock) => mock.mock.calls),
                ),
            ).not.toMatch(/secret_column|private_table/);
        },
    );

    test.each(['nodes', 'depth'] as const)(
        'allows lineage at the %s cap',
        async (cap) => {
            const edges =
                cap === 'nodes'
                    ? {
                          root: Array.from({ length: 499 }, (_, i) =>
                              String(i),
                          ),
                          ...Object.fromEntries(
                              Array.from({ length: 499 }, (_, i) => [
                                  String(i),
                                  [],
                              ]),
                          ),
                      }
                    : {
                          root: ['0'],
                          ...Object.fromEntries(
                              Array.from({ length: 50 }, (_, i) => [
                                  String(i),
                                  i === 49 ? [] : [String(i + 1)],
                              ]),
                          ),
                      };
            const { service, rows } = buildGraph(edges);
            await expect(
                readAgentResults(service, account, 'project', rows.root),
            ).resolves.toMatchObject({ identity: 'marked_person' });
        },
    );

    test('refuses a path beyond the depth cap even when every ancestor has a shortcut from the root', async () => {
        const edges = {
            root: Array.from({ length: 51 }, (_, i) => String(i)),
            ...Object.fromEntries(
                Array.from({ length: 51 }, (_, i) => [
                    String(i),
                    i === 50 ? [] : [String(i + 1)],
                ]),
            ),
        };
        const { service, rows } = buildGraph(edges);
        await expect(
            readAgentResults(service, account, 'project', rows.root),
        ).rejects.toBeInstanceOf(AiAccessRefusedError);
    });

    test('refuses a cycle through a shared ancestor', async () => {
        const { service, rows, logger } = buildGraph({
            root: ['left', 'right'],
            left: ['shared'],
            right: ['shared'],
            shared: ['right'],
        });
        rows.root.requestParameters = {
            sql: 'SELECT secret_column FROM private_table',
        };
        await expect(
            readAgentResults(service, account, 'project', rows.root),
        ).rejects.toMatchObject({
            refusal: {
                reason: AiAccessRefusalReason.RESULT_NOT_AGENT_PRODUCED,
            },
        });
        expect(logger.warn).toHaveBeenCalledExactlyOnceWith(
            'Agent result lineage refused',
            { queryUuid: 'root', refusedNode: 'shared', reason: 'cycle' },
        );
        expect(
            JSON.stringify(
                Object.values(logger).map((mock) => mock.mock.calls),
            ),
        ).not.toMatch(/secret_column|private_table/);
    });
});

describe('agent identity operational logs', () => {
    const prepare = () => {
        const f = setup();
        const logger = { info: vi.fn(), warn: vi.fn(), debug: vi.fn() };
        Object.assign(f.service, { logger });
        return { ...f, logger };
    };
    const assertSafe = (logger: ReturnType<typeof prepare>['logger']) => {
        expect(
            JSON.stringify(
                Object.values(logger).map((mock) => mock.mock.calls),
            ),
        ).not.toMatch(
            /saved-key|agent@example.com|refresh-secret|SELECT secret_column|private_table/,
        );
    };
    afterEach(() => vi.restoreAllMocks());

    test('logs connect failures with user and organization IDs', () => {
        const f = prepare();
        f.service.trackConnectOutcome(
            {
                connectAttemptId: 'attempt',
                userId: 'user',
                organizationId: 'org',
                projectId: null,
                entryPoint: AgentIdentityConnectEntryPoint.UNKNOWN,
            },
            AgentIdentityConnectFailureReason.ACCESS_DENIED,
        );
        expect(f.logger.warn).toHaveBeenCalledExactlyOnceWith(
            'Agent sign-in connect failed',
            {
                userUuid: 'user',
                organizationUuid: 'org',
                reason: AgentIdentityConnectFailureReason.ACCESS_DENIED,
            },
        );
        assertSafe(f.logger);
    });

    test.each(['settings', 'rule'] as const)(
        'audits the %s rule change after saving',
        async (path) => {
            const f = prepare();
            const admin = buildAccount();
            admin.user.ability = new Ability<PossibleAbilities>([
                { action: 'manage', subject: 'Organization' },
            ]);
            const audit = vi
                .spyOn(auditLogger, 'logAuditEvent')
                .mockImplementation(() => {});
            if (path === 'settings')
                await f.service.updateOrganizationSettings(admin, {
                    requireVerifiedAgentSessions: true,
                });
            else
                await f.service.updateOrganizationRule(
                    admin,
                    WarehouseTypes.SNOWFLAKE,
                    { source: 'agent_sign_in' },
                );
            expect(audit).toHaveBeenCalledWith(
                expect.objectContaining({
                    actor: expect.objectContaining({ uuid: admin.user.id }),
                    action: 'update',
                    status: 'allowed',
                    context: {},
                    resource: {
                        type: 'OrganizationAgentIdentityRule',
                        organizationUuid: admin.organization.organizationUuid,
                        metadata: {
                            event: 'agent_identity.rule_updated',
                            warehouseType: WarehouseTypes.SNOWFLAKE,
                            previousSource: 'marked_person',
                            source: 'agent_sign_in',
                        },
                    },
                }),
            );
            expect(JSON.stringify(audit.mock.calls)).not.toMatch(
                /saved-key|agent@example.com|refresh-secret|SELECT/,
            );
            assertSafe(f.logger);
        },
    );

    test('audit failure leaves a successful rule change intact', async () => {
        const f = prepare();
        const admin = buildAccount();
        admin.user.ability = new Ability<PossibleAbilities>([
            { action: 'manage', subject: 'Organization' },
        ]);
        vi.spyOn(auditLogger, 'logAuditEvent').mockImplementation((event) => {
            if (event.resource.type === 'OrganizationAgentIdentityRule')
                throw new Error(
                    'audit unavailable token=refresh-secret agent@example.com',
                );
        });
        await expect(
            f.service.updateOrganizationRule(admin, WarehouseTypes.SNOWFLAKE, {
                source: 'agent_sign_in',
            }),
        ).resolves.toMatchObject({ source: 'agent_sign_in' });
        expect(f.logger.warn).toHaveBeenCalledExactlyOnceWith(
            'Failed to write the agent identity rule audit event',
            {
                errorClass: 'Error',
                errorCode: null,
                errorCategory: null,
                errorMessage: expect.stringContaining('audit unavailable'),
            },
        );
        assertSafe(f.logger);
    });

    test('does not audit an unchanged or failed rule write', async () => {
        const f = prepare();
        const admin = buildAccount();
        admin.user.ability = new Ability<PossibleAbilities>([
            { action: 'manage', subject: 'Organization' },
        ]);
        const audit = vi
            .spyOn(auditLogger, 'logAuditEvent')
            .mockImplementation(() => {});
        f.organizationRules.set.mockResolvedValue({
            changed: false,
            previousSource: 'marked_person',
        });
        await f.service.updateOrganizationRule(
            admin,
            WarehouseTypes.SNOWFLAKE,
            { source: 'marked_person' },
        );
        f.organizationRules.set.mockRejectedValue(new Error('write failed'));
        await expect(
            f.service.updateOrganizationRule(admin, WarehouseTypes.SNOWFLAKE, {
                source: 'agent_sign_in',
            }),
        ).rejects.toThrow('write failed');
        expect(
            audit.mock.calls.filter(
                ([event]) =>
                    event.resource.type === 'OrganizationAgentIdentityRule',
            ),
        ).toEqual([]);
    });

    test.each(['query', 'diagnostic'] as const)(
        'logs one %s session-check refusal with reason and sanitized cause',
        async (kind) => {
            const f = prepare();
            const cause = new TypeError(
                'authentication failed token=refresh-secret agent@example.com SELECT secret_column FROM private_table',
            );
            f.provider.probe.mockResolvedValue({
                ok: false,
                transient: false,
                cause,
                checkedAt: new Date(),
                reason: AiSessionFailureReason.CREDENTIAL_REJECTED,
                message: cause.message,
                observed: { private_key: 'saved-key' },
            });
            const evaluation =
                kind === 'query'
                    ? { kind, surface: QuerySurface.APP }
                    : { kind };
            const refusal = await f.service
                .resolvePlan({ ...args, connection: snowflake, evaluation })
                .catch((error: unknown) => error);
            expect(refusal).toMatchObject({
                cause: {
                    reason: AiSessionFailureReason.CREDENTIAL_REJECTED,
                    cause,
                },
            });
            expect(JSON.stringify(refusal)).not.toContain('cause');
            expect(f.provider.mint).toHaveBeenCalledWith(
                expect.objectContaining({ evaluationKind: kind }),
            );
            expect(
                kind === 'diagnostic' ? f.logger.debug : f.logger.warn,
            ).toHaveBeenCalledExactlyOnceWith(
                'AI access query refused',
                expect.objectContaining({
                    sessionCheckReason:
                        AiSessionFailureReason.CREDENTIAL_REJECTED,
                    errorClass: 'TypeError',
                    errorCode: null,
                    errorMessage: expect.stringContaining(
                        'authentication failed',
                    ),
                }),
            );
            expect(
                kind === 'diagnostic' ? f.logger.warn : f.logger.debug,
            ).not.toHaveBeenCalled();
            assertSafe(f.logger);
        },
    );

    test('preserves a refresh cause when adding sign-in URLs', async () => {
        const f = prepare();
        const cause = new Error('invalid_grant token=refresh-secret');
        const refusal = new AiAccessRefusedError(
            AiAccessRefusalReason.SIGN_IN_EXPIRED,
        );
        withCause(refusal, cause);
        f.provider.mint.mockRejectedValue(refusal);
        await expect(
            f.service.resolvePlan({ ...args, connection: snowflake }),
        ).rejects.toMatchObject({
            cause,
            refusal: { connectUrl: expect.stringContaining('/agent/connect') },
        });
        assertSafe(f.logger);
    });

    test('logs status refusals at debug and stays quiet with the flag off', async () => {
        const f = prepare();
        f.provider.missingPrerequisite.mockResolvedValue(
            AiAccessRefusalReason.NEEDS_SIGN_IN,
        );
        await f.service.getAiAccessForUser({ ...args, connection: snowflake });
        expect(f.logger.warn).not.toHaveBeenCalled();
        expect(f.logger.debug).toHaveBeenCalledWith(
            'AI access query refused',
            expect.objectContaining({
                reason: AiAccessRefusalReason.NEEDS_SIGN_IN,
                userUuid: 'user',
                projectUuid: 'project',
            }),
        );
        assertSafe(f.logger);
        Object.values(f.logger).forEach((mock) => mock.mockClear());
        f.flags.get.mockResolvedValue({ enabled: false });
        await f.service.resolvePlan({ ...args, connection: snowflake });
        expect(
            Object.values(f.logger).flatMap((mock) => mock.mock.calls),
        ).toEqual([]);
    });
});

describe('current identity transitions', () => {
    const bqArgs = { ...args, connection: bigquery };
    const readyResult = {
        queryUuid: 'query',
        status: QueryHistoryStatus.READY,
        context: QueryExecutionContext.AI,
        requestParameters: {
            aiSignInCredentialUuid: slot.identityUuid,
            resultProducer: agentProducer(slot.identityUuid, null, {
                uuid: slot.uuid,
                sourceProjectUuid: 'project',
            }),
        },
        duckdbExecutionReferences: null,
    } as QueryHistoryWithLineage;

    const serviceAccountFixture = () => {
        const fixture = setup();
        fixture.organizationRules.get.mockResolvedValue({
            source: 'ai_service_account',
        });
        fixture.slots.getSecrets.mockResolvedValue({ slot, secrets });
        fixture.projects.getWarehouseCredentialsForBinding.mockResolvedValue(
            bigquery,
        );
        return fixture;
    };

    test('the next resolution reads a replacement and refuses the old results', async () => {
        const { service, slots, organizationRules } = serviceAccountFixture();
        expect(
            getAiExecutionCredentialUuid(await service.resolvePlan(bqArgs)),
        ).toBe(slot.identityUuid);
        await readAgentResults(service, account, 'project', readyResult);
        slots.getSecrets.mockResolvedValue({
            slot: { ...slot, identityUuid: 'new-generation' },
            secrets,
        });
        expect(
            getAiExecutionCredentialUuid(await service.resolvePlan(bqArgs)),
        ).toBe('new-generation');
        await expect(
            readAgentResults(service, account, 'project', readyResult),
        ).rejects.toMatchObject({
            refusal: {
                reason: AiAccessRefusalReason.RESULT_NOT_AGENT_PRODUCED,
            },
        });
        expect(slots.getSecrets).toHaveBeenCalledTimes(4);
        expect(organizationRules.get).toHaveBeenCalledTimes(4);
    });

    test('the next resolution and old result read both reject a removed service account', async () => {
        const { service, slots } = serviceAccountFixture();
        await service.resolvePlan(bqArgs);
        slots.getSecrets.mockResolvedValue(null);
        await expect(service.resolvePlan(bqArgs)).rejects.toMatchObject({
            refusal: {
                reason: AiAccessRefusalReason.AI_SERVICE_ACCOUNT_MISSING,
            },
        });
        await expect(
            readAgentResults(service, account, 'project', readyResult),
        ).rejects.toMatchObject({
            refusal: {
                reason: AiAccessRefusalReason.AI_SERVICE_ACCOUNT_MISSING,
            },
        });
    });

    test.each([false, true])(
        'flag off performs no identity reads with result identity check=%s',
        async (enabled) => {
            const {
                service,
                flags,
                organizationRules,
                organizationSettings,
                slots,
                credentials,
                provider,
                projects,
                historyModel,
            } = setup(enabled);
            flags.get.mockResolvedValue({ enabled: false });
            await expect(service.resolvePlan(bqArgs)).resolves.toBeNull();
            await expect(
                readAgentResults(service, account, 'project', readyResult),
            ).resolves.toBeNull();
            expect(organizationRules.get).not.toHaveBeenCalled();
            expect(organizationSettings.get).not.toHaveBeenCalled();
            expect(historyModel.getDuckdbExecution).not.toHaveBeenCalled();
            expect(slots.getSecrets).not.toHaveBeenCalled();
            expect(slots.getSlot).not.toHaveBeenCalled();
            expect(
                credentials.findAiCredentialWithSecrets,
            ).not.toHaveBeenCalled();
            expect(provider.mint).not.toHaveBeenCalled();
            expect(
                projects.getWarehouseCredentialsForBinding,
            ).not.toHaveBeenCalled();
        },
    );
});

describe('retained results after identity rule changes', () => {
    test.each(
        [bigquery, snowflake].flatMap((selectedConnection) =>
            [false, true].flatMap((enabled) =>
                [false, true].map((composed) => ({
                    selectedConnection,
                    enabled,
                    composed,
                })),
            ),
        ),
    )(
        'checks $selectedConnection.type results after switching to marked person, enabled=$enabled composed=$composed',
        async ({ selectedConnection, enabled, composed }) => {
            const {
                service,
                organizationRules,
                slots,
                projects,
                historyModel,
            } = setup(enabled);
            organizationRules.get.mockResolvedValue({
                source:
                    selectedConnection.type === WarehouseTypes.BIGQUERY
                        ? 'ai_service_account'
                        : 'agent_sign_in',
            });
            slots.getSecrets.mockResolvedValue({ slot, secrets });
            projects.getWarehouseCredentialsForBinding.mockResolvedValue(
                selectedConnection,
            );
            const plan = await service.resolvePlan({
                ...args,
                connection: selectedConnection,
            });
            const source = {
                queryUuid: 'source',
                status: QueryHistoryStatus.READY,
                context: QueryExecutionContext.AI,
                requestParameters: {
                    aiSignInCredentialUuid: getAiExecutionCredentialUuid(plan),
                    resultProducer:
                        selectedConnection.type === WarehouseTypes.SNOWFLAKE
                            ? agentProducer(getAiExecutionCredentialUuid(plan))
                            : WarehouseClientFactory.getResultProducer(
                                  {
                                      warehouseCredentials: selectedConnection,
                                      aiPlan: plan,
                                      warehouseConnectionUuid: null,
                                  },
                                  account.user.id,
                                  agentProducer().agentIdentity,
                                  null,
                                  testAuthMethod(agentProducer().agentIdentity),
                              ),
                },
                duckdbExecutionReferences: null,
            } as QueryHistoryWithLineage;
            await readAgentResults(service, account, 'project', source);
            organizationRules.get.mockResolvedValue({
                source: 'marked_person',
            });
            await expect(
                service.resolvePlan({
                    ...args,
                    connection: selectedConnection,
                }),
            ).resolves.toMatchObject({ identity: 'marked_person' });
            historyModel.get.mockResolvedValue(source);
            const root = composed
                ? ({
                      ...source,
                      queryUuid: 'composed',
                      duckdbExecutionReferences: { source: source.queryUuid },
                      requestParameters: {
                          sql: 'SELECT * FROM source',
                          references: { source: source.queryUuid },
                      },
                  } as QueryHistory)
                : source;
            const read = readAgentResults(service, account, 'project', root);
            if (enabled) {
                await expect(read).rejects.toMatchObject({
                    refusal: {
                        reason: AiAccessRefusalReason.RESULT_NOT_AGENT_PRODUCED,
                    },
                });
            } else {
                await expect(read).resolves.toMatchObject({
                    identity: 'marked_person',
                });
            }
        },
    );

    test.each([undefined, null])(
        'keeps person results readable with stored credential %s',
        async (credential) => {
            const { service, organizationRules } = setup();
            organizationRules.get.mockResolvedValue({
                source: 'marked_person',
            });
            await expect(
                readAgentResults(service, account, 'project', {
                    queryUuid: 'person-query',
                    status: QueryHistoryStatus.READY,
                    context: QueryExecutionContext.AI,
                    requestParameters: {
                        aiSignInCredentialUuid: credential,
                        resultProducer: agentProducer(credential ?? null),
                    },
                } as QueryHistory),
            ).resolves.toMatchObject({ identity: 'marked_person' });
        },
    );
});

describe('silent refresh routing', () => {
    test.each([QuerySurface.MCP, QuerySurface.APP, QuerySurface.API])(
        'returns an administrator-directed OAuth refusal without reconnect or expiry events on %s',
        async (surface) => {
            const { service, registry, analytics } = setup();
            const model = {
                findAiCredentialWithSecrets: vi.fn(async () => ({
                    uuid: 'credential',
                    expiresAt: null,
                    credentials: {
                        type: WarehouseTypes.SNOWFLAKE,
                        authenticationType: SnowflakeAuthenticationType.SSO,
                        refreshToken: 'refresh-token',
                    },
                })),
                rotateRefreshToken: vi.fn(),
                deleteAiCredential: vi.fn(),
            };
            registry.mockReturnValue(
                new AgentSignInResolverHarness({
                    featureFlagModel: {
                        get: vi.fn().mockResolvedValue({ enabled: false }),
                    },
                    refreshTokenRotation: new RefreshTokenRotation({
                        database: createDatabase().database,
                    }),
                    snowflakeAgentClientResolver: {
                        resolve: vi
                            .fn()
                            .mockResolvedValue(snowflakeAgentClientMock),
                    },
                    lightdashConfig: {
                        ...lightdashConfigMock,
                    },
                    userWarehouseCredentialsModel:
                        model as unknown as UserWarehouseCredentialsModel,
                }),
            );
            const exchange = vi
                .spyOn(refresh, 'requestNewAccessToken')
                .mockImplementation((_strategy, _token, callback) =>
                    callback(
                        { statusCode: 400, data: '{"error":"invalid_client"}' },
                        '',
                        '',
                        {},
                    ),
                );
            try {
                await expect(
                    service.resolvePlan({
                        ...args,
                        connection: snowflake,
                        evaluation: { kind: 'query', surface },
                    }),
                ).rejects.toMatchObject({
                    refusal: {
                        reason: AiAccessRefusalReason.WAREHOUSE_NOT_SUPPORTED,
                        action: null,
                        connectUrl: null,
                        message:
                            'The warehouse OAuth client was rejected. Ask an administrator to check the agent sign-in settings.',
                    },
                });
                expect(
                    analytics.track.mock.calls.map(([event]) => event.event),
                ).toEqual(['query.refused']);
                expect(model.rotateRefreshToken).not.toHaveBeenCalled();
                expect(model.deleteAiCredential).not.toHaveBeenCalled();
            } finally {
                exchange.mockRestore();
            }
        },
    );
    test('preserves a retryable error without refusal analytics or URLs', async () => {
        const { service, provider, analytics } = setup();
        const error = new UnexpectedServerError('Try again in a moment.', {
            code: 'warehouse_oauth_refresh_failed',
            retryable: true,
        });
        provider.mint.mockRejectedValue(error);
        await expect(
            service.resolvePlan({ ...args, connection: snowflake }),
        ).rejects.toBe(error);
        expect(analytics.track).not.toHaveBeenCalled();
    });
    test('does not read credentials with agent identity off', async () => {
        const { service, flags, credentials, organizationRules, provider } =
            setup();
        flags.get.mockResolvedValue({ enabled: false });
        await expect(
            service.resolvePlan({ ...args, connection: snowflake }),
        ).resolves.toBeNull();
        expect(flags.get).toHaveBeenCalledExactlyOnceWith({
            user: { userUuid: 'user', organizationUuid: 'org' },
            featureFlagId: FeatureFlags.AgentIdentity,
        });
        expect(credentials.findAiCredentialWithSecrets).not.toHaveBeenCalled();
        expect(organizationRules.get).not.toHaveBeenCalled();
        expect(provider.mint).not.toHaveBeenCalled();
    });
    test('checks agent identity before mint and status', async () => {
        const { service, flags, provider } = setup();
        await service.resolvePlan({ ...args, connection: snowflake });
        expect(flags.get).toHaveBeenCalledExactlyOnceWith({
            user: { userUuid: 'user', organizationUuid: 'org' },
            featureFlagId: FeatureFlags.AgentIdentity,
        });
        expect(provider.mint).toHaveBeenCalled();
        await service.getAiAccessForUser({ ...args, connection: snowflake });
        expect(provider.missingPrerequisite).toHaveBeenCalled();
    });
});

describe('preview AI service account inheritance', () => {
    const previewSetup = () => {
        const f = setup();
        f.organizationRules.get.mockResolvedValue({
            source: 'ai_service_account',
        });
        f.projects.getSummary.mockImplementation(async (uuid: string) => ({
            name: null,
            organizationUuid: 'org',
            type:
                uuid === 'project' ? ProjectType.PREVIEW : ProjectType.DEFAULT,
            upstreamProjectUuid: uuid === 'project' ? 'parent' : undefined,
        }));
        f.projects.getWarehouseCredentialsForBinding.mockResolvedValue(
            bigquery,
        );
        f.slots.getSecrets.mockImplementation(async (uuid: string) =>
            uuid === 'parent'
                ? { slot: { ...slot, projectUuid: 'parent' }, secrets }
                : null,
        );
        return f;
    };
    test('carries parent generation and keeps preview settings and actor', async () => {
        const f = previewSetup();
        f.slots.getSecrets.mockImplementation(async (uuid: string) => ({
            slot: { ...slot, projectUuid: uuid },
            secrets:
                uuid === 'parent'
                    ? secrets
                    : {
                          ...secrets,
                          keyfileContents: {
                              ...secrets.keyfileContents,
                              client_email: 'stale@example.com',
                          },
                      },
        }));
        expect(
            await f.service.resolvePlan({ ...args, connection: bigquery }),
        ).toMatchObject({
            identity: 'ai_service_account',
            identityUuid: slot.identityUuid,
            sourceProjectUuid: 'parent',
            inheritedFromProjectUuid: 'parent',
            credentials: {
                project: bigquery.project,
                dataset: bigquery.dataset,
                keyfileContents: secrets.keyfileContents,
            },
            audit: { personUuid: args.userUuid },
        });
        expect(f.slots.getSecrets).toHaveBeenCalledExactlyOnceWith(
            'parent',
            null,
            true,
        );
    });
    test.each(['missing', 'invalid'] as const)(
        'does not use a stale own account when the parent is %s',
        async (state) => {
            const f = previewSetup();
            f.slots.getSecrets.mockImplementation(async (uuid: string) => {
                if (uuid === 'parent') {
                    if (state === 'invalid')
                        throw new Error('unreadable parent');
                    return null;
                }
                return { slot, secrets };
            });
            await expect(
                f.service.resolvePlan({ ...args, connection: bigquery }),
            ).rejects.toMatchObject({
                refusal: {
                    reason:
                        state === 'missing'
                            ? AiAccessRefusalReason.AI_SERVICE_ACCOUNT_MISSING
                            : AiAccessRefusalReason.AI_SERVICE_ACCOUNT_INVALID,
                },
            });
            expect(f.slots.getSecrets).toHaveBeenCalledExactlyOnceWith(
                'parent',
                null,
                true,
            );
            f.slots.getSlot.mockImplementation(async (uuid: string) =>
                uuid === 'parent' ? null : slot,
            );
            expect(
                await f.service.getAiAccessForUser({
                    ...args,
                    connection: bigquery,
                }),
            ).toMatchObject({
                refusal: {
                    reason: AiAccessRefusalReason.AI_SERVICE_ACCOUNT_MISSING,
                },
            });
            expect(f.slots.getSlot).toHaveBeenCalledExactlyOnceWith(
                'parent',
                null,
            );
        },
    );
    test('reports existing parent metadata when the parent secrets cannot be read', async () => {
        const f = previewSetup();
        f.slots.getSecrets.mockRejectedValue(new Error('unreadable parent'));
        f.slots.getSlot.mockImplementation(async (uuid: string) =>
            uuid === 'parent' ? { ...slot, projectUuid: 'parent' } : null,
        );
        expect(
            await f.service.getAiAccessForUser({
                ...args,
                connection: bigquery,
            }),
        ).toMatchObject({ identity: 'ai_service_account', refusal: null });
        expect(f.slots.getSlot).toHaveBeenCalledExactlyOnceWith('parent', null);
        expect(f.slots.getSecrets).not.toHaveBeenCalled();
        await expect(
            f.service.resolvePlan({ ...args, connection: bigquery }),
        ).rejects.toMatchObject({
            inheritedFromProjectUuid: 'parent',
            refusal: {
                reason: AiAccessRefusalReason.AI_SERVICE_ACCOUNT_INVALID,
            },
        });
    });
    test('preserves missing-project runtime and metadata errors', async () => {
        const f = previewSetup();
        f.projects.getSummary.mockRejectedValue(
            new NotFoundError('missing project'),
        );
        f.slots.getSecrets.mockResolvedValue(null);
        f.slots.getSlot.mockResolvedValue(null);
        await expect(
            f.service.resolvePlan({ ...args, connection: bigquery }),
        ).rejects.toMatchObject({
            refusal: {
                reason: AiAccessRefusalReason.AI_SERVICE_ACCOUNT_INVALID,
            },
        });
        await expect(
            f.service.getAiAccessForUser({ ...args, connection: bigquery }),
        ).rejects.toBeInstanceOf(NotFoundError);
    });
    test('attributes an unreadable parent key refusal to the parent', async () => {
        const f = previewSetup();
        f.slots.getSecrets.mockRejectedValueOnce(
            new Error('broken parent key'),
        );
        await expect(
            f.service.resolvePlan({ ...args, connection: bigquery }),
        ).rejects.toMatchObject({
            inheritedFromProjectUuid: 'parent',
            refusal: {
                reason: AiAccessRefusalReason.AI_SERVICE_ACCOUNT_INVALID,
            },
        });
        expect(f.analytics.track).toHaveBeenCalledWith(
            expect.objectContaining({
                event: 'query.refused',
                properties: expect.objectContaining({
                    projectId: 'project',
                    inheritedFromProjectUuid: 'parent',
                }),
            }),
        );
    });
    test('reports inherited slot metadata without decrypting', async () => {
        const f = previewSetup();
        f.slots.getSlot.mockResolvedValue(slot);
        expect(
            await f.service.getAiAccessForUser({
                ...args,
                connection: bigquery,
            }),
        ).toMatchObject({ identity: 'ai_service_account', refusal: null });
        expect(f.slots.getSecrets).not.toHaveBeenCalled();
        expect(f.slots.getSlot).toHaveBeenLastCalledWith('parent', null);
    });
    test('does not resolve inherited credentials when the flag is off', async () => {
        const f = previewSetup();
        f.flags.get.mockResolvedValue({ enabled: false });
        expect(
            await f.service.resolvePlan({ ...args, connection: bigquery }),
        ).toBeNull();
        expect(f.slots.getSecrets).not.toHaveBeenCalled();
    });
    test('compares stored lineage with the current parent generation', async () => {
        const f = previewSetup();
        const history = {
            queryUuid: 'query',
            context: QueryExecutionContext.AI,
            status: QueryHistoryStatus.READY,
            requestParameters: {
                aiSignInCredentialUuid: slot.identityUuid,
                resultProducer: agentProducer(slot.identityUuid, null, {
                    uuid: slot.uuid,
                    sourceProjectUuid: 'parent',
                }),
            },
        } as QueryHistory;
        expect(
            await readAgentResults(f.service, account, 'project', history),
        ).toMatchObject({
            identityUuid: slot.identityUuid,
            sourceProjectUuid: 'parent',
        });
        f.slots.getSecrets.mockImplementation(async (uuid: string) =>
            uuid === 'parent'
                ? { slot: { ...slot, identityUuid: 'replaced' }, secrets }
                : null,
        );
        await expect(
            readAgentResults(f.service, account, 'project', history),
        ).rejects.toMatchObject({
            refusal: {
                reason: AiAccessRefusalReason.RESULT_NOT_AGENT_PRODUCED,
            },
        });
    });
});

it('materializes the plan with the slot row, generation and source project', async () => {
    const f = setup();
    f.organizationRules.get.mockResolvedValue({ source: 'ai_service_account' });
    f.slots.getSecrets.mockResolvedValue({ slot, secrets });
    const plan = await f.service.resolvePlan({ ...args, connection: bigquery });
    if (plan?.identity !== 'ai_service_account') {
        throw new Error('Expected a shared agent account plan');
    }
    const credentials = plan.credentials as MaterializedCredentials;
    expect(credentials[credentialResolution]?.cacheKeyIdentity).toEqual([
        'ai-service-account-v1',
        WarehouseTypes.BIGQUERY,
        slot.uuid,
        slot.identityUuid,
        args.projectUuid,
    ]);
});

describe('Databricks AI service account runtime', () => {
    const databricksSecrets = {
        type: WarehouseTypes.DATABRICKS,
        authenticationType: DatabricksAuthenticationType.OAUTH_M2M,
        oauthClientId: 'slot-id',
        oauthClientSecret: 'slot-secret',
    } as const;
    const databricksConnection: CreateWarehouseCredentials = {
        type: WarehouseTypes.DATABRICKS,
        serverHostName: 'adb-123.4.azuredatabricks.net',
        httpPath: '/sql/preview',
        database: 'schema',
        personalAccessToken: 'project-pat',
        token: 'person-token',
        refreshToken: 'person-refresh',
        requireUserCredentials: true,
    };
    beforeEach(() => {
        vi.mocked(exchangeDatabricksOAuthCredentials)
            .mockReset()
            .mockResolvedValue({ accessToken: 'slot-token' });
    });
    test.each(actorCases.slice(0, 2))(
        'resolves only slot M2M credentials for $actor',
        async (actor) => {
            const f = setup();
            f.organizationRules.get.mockResolvedValue({
                source: 'ai_service_account',
            });
            f.slots.getSecrets.mockResolvedValue({
                slot: {
                    ...slot,
                    warehouseType: WarehouseTypes.DATABRICKS,
                    method: 'oauth_m2m',
                },
                secrets: databricksSecrets,
            });
            const plan = await f.service.resolvePlan({
                ...args,
                ...actor,
                connection: databricksConnection,
            });
            expect(plan).toMatchObject({
                identity: 'ai_service_account',
                identityUuid: slot.identityUuid,
                credentials: {
                    ...databricksSecrets,
                    token: 'slot-token',
                    httpPath: '/sql/preview',
                    requireUserCredentials: false,
                },
            });
            if (plan?.identity !== 'ai_service_account')
                throw new Error('Expected slot plan');
            expect(plan.credentials).not.toHaveProperty('refreshToken');
            expect(plan.credentials).not.toHaveProperty('personalAccessToken');
            expect(
                (plan.credentials as MaterializedCredentials)[
                    credentialResolution
                ]?.cacheable,
            ).toBe(false);
            expect(f.provider.mint).not.toHaveBeenCalled();
            expect(
                exchangeDatabricksOAuthCredentials,
            ).toHaveBeenCalledExactlyOnceWith(
                'adb-123.4.azuredatabricks.net',
                'slot-id',
                'slot-secret',
            );
        },
    );
    test.each(actorCases.slice(0, 2))(
        'flag off skips stored Databricks rules and slots for $actor',
        async (actor) => {
            const f = setup();
            f.organizationRules.get.mockResolvedValue({
                source: 'ai_service_account',
            });
            f.slots.getSecrets.mockResolvedValue({
                slot,
                secrets: databricksSecrets,
            });
            f.flags.get.mockResolvedValue({ enabled: false });
            expect(
                await f.service.resolvePlan({
                    ...args,
                    ...actor,
                    connection: databricksConnection,
                }),
            ).toBeNull();
            expect(f.organizationRules.get).not.toHaveBeenCalled();
            expect(f.slots.getSecrets).not.toHaveBeenCalled();
            expect(f.provider.mint).not.toHaveBeenCalled();
            expect(exchangeDatabricksOAuthCredentials).not.toHaveBeenCalled();
        },
    );
    test.each(['missing', 'unreadable', 'mismatch', 'exchange'] as const)(
        'refuses %s slots without falling back',
        async (failure) => {
            const f = setup();
            f.organizationRules.get.mockResolvedValue({
                source: 'ai_service_account',
            });
            f.slots.getSecrets.mockResolvedValue(
                failure === 'missing'
                    ? null
                    : {
                          slot,
                          secrets:
                              failure === 'mismatch'
                                  ? secrets
                                  : databricksSecrets,
                      },
            );
            if (failure === 'unreadable')
                f.slots.getSecrets.mockRejectedValue(new Error('slot-secret'));
            if (failure === 'exchange')
                vi.mocked(exchangeDatabricksOAuthCredentials).mockRejectedValue(
                    new Error('slot-secret'),
                );
            await expect(
                f.service.resolvePlan({
                    ...args,
                    connection: databricksConnection,
                }),
            ).rejects.toMatchObject({
                refusal: {
                    reason:
                        failure === 'missing'
                            ? AiAccessRefusalReason.AI_SERVICE_ACCOUNT_MISSING
                            : AiAccessRefusalReason.AI_SERVICE_ACCOUNT_INVALID,
                },
            });
            expect(f.provider.mint).not.toHaveBeenCalled();
            expect(JSON.stringify(f.analytics.track.mock.calls)).not.toContain(
                'slot-secret',
            );
        },
    );
});

describe('Snowflake slot provenance and refusals', () => {
    test.each([
        [
            QueryExecutionContext.AI,
            QuerySurface.APP,
            AgentActorSurface.IN_APP_AGENT,
        ],
        [
            QueryExecutionContext.AI,
            QuerySurface.SLACK,
            AgentActorSurface.SLACK_AGENT,
        ],
        [
            QueryExecutionContext.MCP_RUN_SQL,
            QuerySurface.MCP,
            AgentActorSurface.MCP,
        ],
    ] as const)(
        'represents the person for %s %s without OAuth prerequisites',
        async (context, surface, actorSurface) => {
            const f = setup();
            f.organizationRules.get.mockResolvedValue({
                source: 'ai_service_account',
            });
            f.provider.configurationError.mockResolvedValue(
                'OAuth is not configured',
            );
            f.slots.getSecrets.mockResolvedValue({
                slot: { ...slot, warehouseType: WarehouseTypes.SNOWFLAKE },
                secrets: snowflakeSecrets,
            });
            const plan = await f.service.resolvePlan({
                ...args,
                connection: snowflake,
                context,
                evaluation: { kind: 'query', surface },
                agentIdentity: buildAgentIdentityClaim({
                    subject: { type: 'user', uuid: args.userUuid },
                    surface: actorSurface,
                    clientId: 'client',
                }),
            });
            expect(plan).toMatchObject({
                identity: 'ai_service_account',
                agentIdentity: {
                    subject: { type: 'user', uuid: 'user' },
                    act: { surface: actorSurface },
                },
                audit: {
                    personUuid: 'user',
                    queryTags: { agent: 'true', ai_principal: 'user' },
                },
                credentials: {
                    ...snowflakeSecrets,
                    account: 'account',
                    database: 'test',
                },
            });
            expect(plan?.assurances).not.toContainEqual({
                kind: 'agent_session_active',
            });
            expect(f.provider.configurationError).not.toHaveBeenCalled();
            expect(f.provider.mint).not.toHaveBeenCalled();
        },
    );
    test('refuses a wrong-warehouse slot in execution and metadata without provider fallback', async () => {
        const f = setup();
        f.organizationRules.get.mockResolvedValue({
            source: 'ai_service_account',
        });
        f.slots.getSecrets.mockResolvedValue({ slot, secrets });
        f.slots.getSlot.mockResolvedValue(slot);
        await expect(
            f.service.resolvePlan({ ...args, connection: snowflake }),
        ).rejects.toMatchObject({
            refusal: {
                reason: AiAccessRefusalReason.AI_SERVICE_ACCOUNT_INVALID,
            },
        });
        expect(
            await f.service.getAiAccessForUser({
                ...args,
                connection: snowflake,
            }),
        ).toMatchObject({
            refusal: {
                reason: AiAccessRefusalReason.AI_SERVICE_ACCOUNT_INVALID,
            },
        });
        expect(f.provider.mint).not.toHaveBeenCalled();
        expect(f.analytics.track).toHaveBeenCalledTimes(1);
    });
    test('reports missing Snowflake projects when the slot rule is saved', async () => {
        const f = setup();
        f.slots.findProjectsMissingSlot.mockResolvedValue([
            { projectUuid: 'missing', name: 'Missing' },
        ]);
        const admin = buildAccount();
        admin.user.ability = new Ability<PossibleAbilities>([
            { action: 'manage', subject: 'Organization' },
        ]);
        expect(
            await f.service.updateOrganizationRule(
                admin,
                WarehouseTypes.SNOWFLAKE,
                { source: 'ai_service_account' },
            ),
        ).toMatchObject({
            source: 'ai_service_account',
            projectsMissingAiServiceAccount: [
                { projectUuid: 'missing', name: 'Missing' },
            ],
        });
        expect(f.slots.findProjectsMissingSlot).toHaveBeenCalledWith(
            admin.organization.organizationUuid,
            WarehouseTypes.SNOWFLAKE,
        );
    });
});

describe('agent resolver refusal mapping', () => {
    test.each([
        [
            { kind: 'credential', classification: 'missing' },
            AiAccessRefusalReason.NEEDS_SIGN_IN,
        ],
        [
            { kind: 'credential', classification: 'unusable' },
            AiAccessRefusalReason.NEEDS_SIGN_IN,
        ],
        [
            { kind: 'credential', classification: 'source_changed' },
            AiAccessRefusalReason.NEEDS_SIGN_IN,
        ],
        [
            { kind: 'credential', classification: 'binding_mismatch' },
            AiAccessRefusalReason.SIGN_IN_EXPIRED,
        ],
        [
            { kind: 'client', classification: 'missing' },
            AiAccessRefusalReason.WAREHOUSE_NOT_SUPPORTED,
        ],
        [
            { kind: 'refresh', classification: 'grant_gone' },
            AiAccessRefusalReason.SIGN_IN_EXPIRED,
        ],
        [
            { kind: 'refresh', classification: 'configuration' },
            AiAccessRefusalReason.WAREHOUSE_NOT_SUPPORTED,
        ],
    ] as const)(
        'maps %j to %s with the original cause and refusal details',
        async (failure, reason) => {
            const f = setup();
            const cause = new Error('private credential detail');
            f.provider.mint.mockRejectedValue(
                new AgentCredentialResolutionError(failure, cause),
            );
            const result = await f.service
                .resolvePlan({ ...args, connection: snowflake })
                .catch((error: unknown) => error);
            expect(result).toMatchObject({ refusal: { reason }, cause });
            if (failure.classification === 'configuration') {
                expect(result).toMatchObject({
                    refusal: {
                        message:
                            'The warehouse OAuth client was rejected. Ask an administrator to check the agent sign-in settings.',
                        action: null,
                        connectUrl: null,
                    },
                });
            }
            expect(JSON.stringify(result)).not.toContain(
                'private credential detail',
            );
            expect(f.analytics.track).toHaveBeenCalled();
        },
    );

    test('keeps temporary refresh failures retryable without emitting a refusal', async () => {
        const f = setup();
        const cause = new Error('network failure');
        f.provider.mint.mockRejectedValue(
            new AgentCredentialResolutionError(
                { kind: 'refresh', classification: 'temporary' },
                cause,
            ),
        );
        await expect(
            f.service.resolvePlan({ ...args, connection: snowflake }),
        ).rejects.toMatchObject({
            data: { code: 'warehouse_oauth_refresh_failed', retryable: true },
            cause,
        });
        expect(f.analytics.track).not.toHaveBeenCalled();
    });
});

describe('Athena AI service account runtime', () => {
    test.each(actorCases.slice(0, 2))(
        'resolves only slot access-key credentials for $actor',
        async (actor) => {
            const f = setup();
            f.organizationRules.get.mockResolvedValue({
                source: 'ai_service_account',
            });
            f.slots.getSecrets.mockResolvedValue({
                slot: {
                    ...slot,
                    warehouseType: WarehouseTypes.ATHENA,
                    method: 'access_key',
                },
                secrets: athenaSecrets,
            });
            const plan = await f.service.resolvePlan({
                ...args,
                ...actor,
                connection: athenaConnection,
            });
            expect(plan).toMatchObject({
                identity: 'ai_service_account',
                identityUuid: slot.identityUuid,
                credentials: {
                    ...athenaSecrets,
                    region: 'eu-west-1',
                    workGroup: 'agent-workgroup',
                    requireUserCredentials: false,
                },
            });
            if (plan?.identity !== 'ai_service_account')
                throw new Error('Expected slot plan');
            expect(plan.credentials).not.toHaveProperty('refreshToken');
            expect(plan.credentials).not.toHaveProperty('personalAccessToken');
            expect(plan.credentials).not.toHaveProperty('assumeRoleArn');
            expect(plan.credentials).not.toHaveProperty('webIdentityAudience');
            expect(plan.credentials).not.toHaveProperty('sessionToken');
            expect(f.provider.mint).not.toHaveBeenCalled();
        },
    );
    test.each(actorCases.slice(0, 2))(
        'flag off skips stored Athena rules and slots for $actor',
        async (actor) => {
            const f = setup();
            f.organizationRules.get.mockResolvedValue({
                source: 'ai_service_account',
            });
            f.slots.getSecrets.mockResolvedValue({
                slot,
                secrets: athenaSecrets,
            });
            f.flags.get.mockResolvedValue({ enabled: false });
            expect(
                await f.service.resolvePlan({
                    ...args,
                    ...actor,
                    connection: athenaConnection,
                }),
            ).toBeNull();
            expect(f.organizationRules.get).not.toHaveBeenCalled();
            expect(f.slots.getSecrets).not.toHaveBeenCalled();
            expect(f.provider.mint).not.toHaveBeenCalled();
        },
    );
    test.each(['missing', 'unreadable', 'mismatch', 'method'] as const)(
        'refuses %s slots without falling back',
        async (failure) => {
            const f = setup();
            f.organizationRules.get.mockResolvedValue({
                source: 'ai_service_account',
            });
            f.slots.getSecrets.mockResolvedValue(
                failure === 'missing'
                    ? null
                    : {
                          slot,
                          secrets:
                              failure === 'mismatch' ? secrets : athenaSecrets,
                      },
            );
            if (failure === 'unreadable')
                f.slots.getSecrets.mockRejectedValue(new Error('slot-secret'));
            if (failure === 'method')
                f.slots.getSecrets.mockResolvedValue({
                    slot,
                    secrets: {
                        ...athenaSecrets,
                        authenticationType: 'iam_role',
                    } as never,
                });
            await expect(
                f.service.resolvePlan({
                    ...args,
                    connection: athenaConnection,
                }),
            ).rejects.toMatchObject({
                refusal: {
                    reason:
                        failure === 'missing'
                            ? AiAccessRefusalReason.AI_SERVICE_ACCOUNT_MISSING
                            : AiAccessRefusalReason.AI_SERVICE_ACCOUNT_INVALID,
                },
            });
            expect(f.provider.mint).not.toHaveBeenCalled();
            expect(JSON.stringify(f.analytics.track.mock.calls)).not.toContain(
                'slot-secret',
            );
        },
    );
});
describe('Athena slot availability', () => {
    test.each(['missing', 'method', 'type'] as const)(
        'refuses %s metadata without reading keys',
        async (failure) => {
            const f = setup();
            f.organizationRules.get.mockResolvedValue({
                source: 'ai_service_account',
            });
            f.slots.getSlot.mockResolvedValue(
                failure === 'missing'
                    ? null
                    : {
                          ...slot,
                          warehouseType:
                              failure === 'type'
                                  ? WarehouseTypes.BIGQUERY
                                  : WarehouseTypes.ATHENA,
                          method:
                              failure === 'method' ? 'iam_role' : 'access_key',
                      },
            );
            expect(
                await f.service.getAiAccessForUser({
                    ...args,
                    connection: athenaConnection,
                }),
            ).toMatchObject({
                refusal: {
                    reason:
                        failure === 'missing'
                            ? AiAccessRefusalReason.AI_SERVICE_ACCOUNT_MISSING
                            : AiAccessRefusalReason.AI_SERVICE_ACCOUNT_INVALID,
                },
            });
            expect(f.slots.getSecrets).not.toHaveBeenCalled();
        },
    );
});

it('refuses anonymous Athena agent execution before reading the slot', async () => {
    const f = setup();
    f.organizationRules.get.mockResolvedValue({ source: 'ai_service_account' });
    await expect(
        f.service.resolvePlan({
            ...args,
            connection: athenaConnection,
            isRegisteredUser: false,
            isServiceAccount: false,
        }),
    ).rejects.toMatchObject({
        refusal: { reason: AiAccessRefusalReason.EMBED_NOT_SUPPORTED },
    });
    expect(f.slots.getSecrets).not.toHaveBeenCalled();
});

test.each(agentActionTestCases)(
    'warehouse refusal ledger: %s',
    async (_, surface, enabled, count) => {
        const { service, analytics } = setup();
        await withAgentActionScope(
            {
                userUuid: args.userUuid,
                organizationUuid: args.organizationUuid,
            } as SessionUser,
            surface,
            enabled,
            async () => {
                service.trackQueryRefusal(
                    { ...args, warehouseType: WarehouseTypes.POSTGRES },
                    AiAccessRefusalReason.NEEDS_SIGN_IN,
                );
                await Promise.resolve();
            },
        );
        expect(service['agentActionLogModel'].insert).toHaveBeenCalledTimes(
            count,
        );
        if (count)
            expect(service['agentActionLogModel'].insert).toHaveBeenCalledWith(
                expect.objectContaining({
                    outcome: 'denied',
                    policy_layer: 'warehouse_identity',
                    reason_code: AiAccessRefusalReason.NEEDS_SIGN_IN,
                    object_uuid: null,
                }),
            );
        expect(analytics.track).toHaveBeenCalledWith(
            expect.objectContaining({ event: 'query.refused' }),
        );
    },
);
describe('Postgres AI service account runtime', () => {
    test.each(actorCases.slice(0, 2))(
        'resolves only slot user and password credentials for $actor',
        async (actor) => {
            const f = setup();
            f.organizationRules.get.mockResolvedValue({
                source: 'ai_service_account',
            });
            f.slots.getSecrets.mockResolvedValue({
                slot: {
                    ...slot,
                    warehouseType: WarehouseTypes.POSTGRES,
                    method: 'password',
                },
                secrets: postgresSecrets,
            });
            const plan = await f.service.resolvePlan({
                ...args,
                ...actor,
                connection: postgresConnection,
            });
            expect(plan).toMatchObject({
                identity: 'ai_service_account',
                identityUuid: slot.identityUuid,
                credentials: {
                    ...postgresSecrets,
                    host: 'warehouse.internal',
                    sshTunnelPrivateKey: 'tunnel-private',
                    requireUserCredentials: false,
                },
            });
            if (plan?.identity !== 'ai_service_account')
                throw new Error('Expected slot plan');
            expect(plan.credentials).not.toHaveProperty('refreshToken');
            expect(plan.credentials).not.toHaveProperty('personalAccessToken');
            expect(plan.credentials).not.toHaveProperty('role');
            expect(plan.credentials).not.toHaveProperty('sslcert');
            expect(plan.credentials).not.toHaveProperty('sslkey');
            expect(plan.credentials).not.toHaveProperty('webIdentityAudience');
            expect(plan.credentials).not.toHaveProperty('sessionToken');
            expect(f.provider.mint).not.toHaveBeenCalled();
        },
    );
    test.each(actorCases.slice(0, 2))(
        'flag off skips stored Postgres rules and slots for $actor',
        async (actor) => {
            const f = setup();
            f.organizationRules.get.mockResolvedValue({
                source: 'ai_service_account',
            });
            f.slots.getSecrets.mockResolvedValue({
                slot,
                secrets: postgresSecrets,
            });
            f.flags.get.mockResolvedValue({ enabled: false });
            expect(
                await f.service.resolvePlan({
                    ...args,
                    ...actor,
                    connection: postgresConnection,
                }),
            ).toBeNull();
            expect(f.organizationRules.get).not.toHaveBeenCalled();
            expect(f.slots.getSecrets).not.toHaveBeenCalled();
            expect(f.provider.mint).not.toHaveBeenCalled();
        },
    );
    test.each(['missing', 'unreadable', 'mismatch', 'method'] as const)(
        'refuses %s slots without falling back',
        async (failure) => {
            const f = setup();
            f.organizationRules.get.mockResolvedValue({
                source: 'ai_service_account',
            });
            f.slots.getSecrets.mockResolvedValue(
                failure === 'missing'
                    ? null
                    : {
                          slot,
                          secrets:
                              failure === 'mismatch'
                                  ? secrets
                                  : postgresSecrets,
                      },
            );
            if (failure === 'unreadable')
                f.slots.getSecrets.mockRejectedValue(new Error('slot-secret'));
            if (failure === 'method')
                f.slots.getSecrets.mockResolvedValue({
                    slot,
                    secrets: {
                        ...postgresSecrets,
                        authenticationType: 'iam_role',
                    } as never,
                });
            await expect(
                f.service.resolvePlan({
                    ...args,
                    connection: postgresConnection,
                }),
            ).rejects.toMatchObject({
                refusal: {
                    reason:
                        failure === 'missing'
                            ? AiAccessRefusalReason.AI_SERVICE_ACCOUNT_MISSING
                            : AiAccessRefusalReason.AI_SERVICE_ACCOUNT_INVALID,
                },
            });
            expect(f.provider.mint).not.toHaveBeenCalled();
            expect(JSON.stringify(f.analytics.track.mock.calls)).not.toContain(
                'slot-secret',
            );
        },
    );
});
describe('Postgres slot availability', () => {
    test.each(['missing', 'method', 'type'] as const)(
        'refuses %s metadata without reading keys',
        async (failure) => {
            const f = setup();
            f.organizationRules.get.mockResolvedValue({
                source: 'ai_service_account',
            });
            f.slots.getSlot.mockResolvedValue(
                failure === 'missing'
                    ? null
                    : {
                          ...slot,
                          warehouseType:
                              failure === 'type'
                                  ? WarehouseTypes.BIGQUERY
                                  : WarehouseTypes.POSTGRES,
                          method:
                              failure === 'method' ? 'iam_role' : 'password',
                      },
            );
            expect(
                await f.service.getAiAccessForUser({
                    ...args,
                    connection: postgresConnection,
                }),
            ).toMatchObject({
                refusal: {
                    reason:
                        failure === 'missing'
                            ? AiAccessRefusalReason.AI_SERVICE_ACCOUNT_MISSING
                            : AiAccessRefusalReason.AI_SERVICE_ACCOUNT_INVALID,
                },
            });
            expect(f.slots.getSecrets).not.toHaveBeenCalled();
        },
    );
});

it('refuses anonymous Postgres agent execution before reading the slot', async () => {
    const f = setup();
    f.organizationRules.get.mockResolvedValue({ source: 'ai_service_account' });
    await expect(
        f.service.resolvePlan({
            ...args,
            connection: postgresConnection,
            isRegisteredUser: false,
            isServiceAccount: false,
        }),
    ).rejects.toMatchObject({
        refusal: { reason: AiAccessRefusalReason.EMBED_NOT_SUPPORTED },
    });
    expect(f.slots.getSecrets).not.toHaveBeenCalled();
});

describe('Redshift AI service account runtime', () => {
    test.each(actorCases.slice(0, 2))(
        'resolves only slot user and password credentials for $actor',
        async (actor) => {
            const f = setup();
            f.organizationRules.get.mockResolvedValue({
                source: 'ai_service_account',
            });
            f.slots.getSecrets.mockResolvedValue({
                slot: {
                    ...slot,
                    warehouseType: WarehouseTypes.REDSHIFT,
                    method: 'password',
                },
                secrets: redshiftSecrets,
            });
            const plan = await f.service.resolvePlan({
                ...args,
                ...actor,
                connection: redshiftConnection,
            });
            expect(plan).toMatchObject({
                identity: 'ai_service_account',
                identityUuid: slot.identityUuid,
                credentials: {
                    ...redshiftSecrets,
                    host: 'warehouse.internal',
                    sshTunnelPrivateKey: 'tunnel-private',
                    requireUserCredentials: false,
                },
            });
            if (plan?.identity !== 'ai_service_account')
                throw new Error('Expected slot plan');
            expect(plan.credentials).not.toHaveProperty('refreshToken');
            expect(plan.credentials).not.toHaveProperty('personalAccessToken');
            expect(plan.credentials).not.toHaveProperty('role');
            expect(plan.credentials).not.toHaveProperty('sslcert');
            expect(plan.credentials).not.toHaveProperty('sslkey');
            expect(plan.credentials).not.toHaveProperty('webIdentityAudience');
            expect(plan.credentials).not.toHaveProperty('sessionToken');
            expect(f.provider.mint).not.toHaveBeenCalled();
        },
    );
    test.each(actorCases.slice(0, 2))(
        'flag off skips stored Redshift rules and slots for $actor',
        async (actor) => {
            const f = setup();
            f.organizationRules.get.mockResolvedValue({
                source: 'ai_service_account',
            });
            f.slots.getSecrets.mockResolvedValue({
                slot,
                secrets: redshiftSecrets,
            });
            f.flags.get.mockResolvedValue({ enabled: false });
            expect(
                await f.service.resolvePlan({
                    ...args,
                    ...actor,
                    connection: redshiftConnection,
                }),
            ).toBeNull();
            expect(f.organizationRules.get).not.toHaveBeenCalled();
            expect(f.slots.getSecrets).not.toHaveBeenCalled();
            expect(f.provider.mint).not.toHaveBeenCalled();
        },
    );
    test.each(['missing', 'unreadable', 'mismatch', 'method'] as const)(
        'refuses %s slots without falling back',
        async (failure) => {
            const f = setup();
            f.organizationRules.get.mockResolvedValue({
                source: 'ai_service_account',
            });
            f.slots.getSecrets.mockResolvedValue(
                failure === 'missing'
                    ? null
                    : {
                          slot,
                          secrets:
                              failure === 'mismatch'
                                  ? secrets
                                  : redshiftSecrets,
                      },
            );
            if (failure === 'unreadable')
                f.slots.getSecrets.mockRejectedValue(new Error('slot-secret'));
            if (failure === 'method')
                f.slots.getSecrets.mockResolvedValue({
                    slot,
                    secrets: {
                        ...redshiftSecrets,
                        authenticationType: 'iam_role',
                    } as never,
                });
            await expect(
                f.service.resolvePlan({
                    ...args,
                    connection: redshiftConnection,
                }),
            ).rejects.toMatchObject({
                refusal: {
                    reason:
                        failure === 'missing'
                            ? AiAccessRefusalReason.AI_SERVICE_ACCOUNT_MISSING
                            : AiAccessRefusalReason.AI_SERVICE_ACCOUNT_INVALID,
                },
            });
            expect(f.provider.mint).not.toHaveBeenCalled();
            expect(JSON.stringify(f.analytics.track.mock.calls)).not.toContain(
                'slot-secret',
            );
        },
    );
});
describe('Redshift slot availability', () => {
    test.each(['missing', 'method', 'type'] as const)(
        'refuses %s metadata without reading keys',
        async (failure) => {
            const f = setup();
            f.organizationRules.get.mockResolvedValue({
                source: 'ai_service_account',
            });
            f.slots.getSlot.mockResolvedValue(
                failure === 'missing'
                    ? null
                    : {
                          ...slot,
                          warehouseType:
                              failure === 'type'
                                  ? WarehouseTypes.BIGQUERY
                                  : WarehouseTypes.REDSHIFT,
                          method:
                              failure === 'method' ? 'iam_role' : 'password',
                      },
            );
            expect(
                await f.service.getAiAccessForUser({
                    ...args,
                    connection: redshiftConnection,
                }),
            ).toMatchObject({
                refusal: {
                    reason:
                        failure === 'missing'
                            ? AiAccessRefusalReason.AI_SERVICE_ACCOUNT_MISSING
                            : AiAccessRefusalReason.AI_SERVICE_ACCOUNT_INVALID,
                },
            });
            expect(f.slots.getSecrets).not.toHaveBeenCalled();
        },
    );
});

it('refuses anonymous Redshift agent execution before reading the slot', async () => {
    const f = setup();
    f.organizationRules.get.mockResolvedValue({ source: 'ai_service_account' });
    await expect(
        f.service.resolvePlan({
            ...args,
            connection: redshiftConnection,
            isRegisteredUser: false,
            isServiceAccount: false,
        }),
    ).rejects.toMatchObject({
        refusal: { reason: AiAccessRefusalReason.EMBED_NOT_SUPPORTED },
    });
    expect(f.slots.getSecrets).not.toHaveBeenCalled();
});

describe('Trino AI service account runtime', () => {
    test.each(actorCases.slice(0, 2))(
        'resolves only slot user and password credentials for $actor',
        async (actor) => {
            const f = setup();
            f.organizationRules.get.mockResolvedValue({
                source: 'ai_service_account',
            });
            f.slots.getSecrets.mockResolvedValue({
                slot: {
                    ...slot,
                    warehouseType: WarehouseTypes.TRINO,
                    method: 'password',
                },
                secrets: trinoSecrets,
            });
            const plan = await f.service.resolvePlan({
                ...args,
                ...actor,
                connection: trinoConnection,
            });
            expect(plan).toMatchObject({
                identity: 'ai_service_account',
                identityUuid: slot.identityUuid,
                credentials: {
                    ...trinoSecrets,
                    host: 'warehouse.internal',
                    requireUserCredentials: false,
                },
            });
            if (plan?.identity !== 'ai_service_account')
                throw new Error('Expected slot plan');
            expect(plan.credentials).not.toHaveProperty('refreshToken');
            expect(plan.credentials).not.toHaveProperty('personalAccessToken');
            expect(plan.credentials).not.toHaveProperty('role');
            expect(plan.credentials).not.toHaveProperty('sslcert');
            expect(plan.credentials).not.toHaveProperty('sslkey');
            expect(plan.credentials).not.toHaveProperty('webIdentityAudience');
            expect(plan.credentials).not.toHaveProperty('sessionToken');
            expect(f.provider.mint).not.toHaveBeenCalled();
        },
    );
    test.each(actorCases.slice(0, 2))(
        'flag off skips stored Trino rules and slots for $actor',
        async (actor) => {
            const f = setup();
            f.organizationRules.get.mockResolvedValue({
                source: 'ai_service_account',
            });
            f.slots.getSecrets.mockResolvedValue({
                slot,
                secrets: trinoSecrets,
            });
            f.flags.get.mockResolvedValue({ enabled: false });
            expect(
                await f.service.resolvePlan({
                    ...args,
                    ...actor,
                    connection: trinoConnection,
                }),
            ).toBeNull();
            expect(f.organizationRules.get).not.toHaveBeenCalled();
            expect(f.slots.getSecrets).not.toHaveBeenCalled();
            expect(f.provider.mint).not.toHaveBeenCalled();
        },
    );
    test.each(['missing', 'unreadable', 'mismatch', 'method'] as const)(
        'refuses %s slots without falling back',
        async (failure) => {
            const f = setup();
            f.organizationRules.get.mockResolvedValue({
                source: 'ai_service_account',
            });
            f.slots.getSecrets.mockResolvedValue(
                failure === 'missing'
                    ? null
                    : {
                          slot,
                          secrets:
                              failure === 'mismatch' ? secrets : trinoSecrets,
                      },
            );
            if (failure === 'unreadable')
                f.slots.getSecrets.mockRejectedValue(new Error('slot-secret'));
            if (failure === 'method')
                f.slots.getSecrets.mockResolvedValue({
                    slot,
                    secrets: {
                        ...trinoSecrets,
                        authenticationType: 'iam_role',
                    } as never,
                });
            await expect(
                f.service.resolvePlan({
                    ...args,
                    connection: trinoConnection,
                }),
            ).rejects.toMatchObject({
                refusal: {
                    reason:
                        failure === 'missing'
                            ? AiAccessRefusalReason.AI_SERVICE_ACCOUNT_MISSING
                            : AiAccessRefusalReason.AI_SERVICE_ACCOUNT_INVALID,
                },
            });
            expect(f.provider.mint).not.toHaveBeenCalled();
            expect(JSON.stringify(f.analytics.track.mock.calls)).not.toContain(
                'slot-secret',
            );
        },
    );
});
describe('Trino slot availability', () => {
    test.each(['missing', 'method', 'type'] as const)(
        'refuses %s metadata without reading keys',
        async (failure) => {
            const f = setup();
            f.organizationRules.get.mockResolvedValue({
                source: 'ai_service_account',
            });
            f.slots.getSlot.mockResolvedValue(
                failure === 'missing'
                    ? null
                    : {
                          ...slot,
                          warehouseType:
                              failure === 'type'
                                  ? WarehouseTypes.BIGQUERY
                                  : WarehouseTypes.TRINO,
                          method:
                              failure === 'method' ? 'iam_role' : 'password',
                      },
            );
            expect(
                await f.service.getAiAccessForUser({
                    ...args,
                    connection: trinoConnection,
                }),
            ).toMatchObject({
                refusal: {
                    reason:
                        failure === 'missing'
                            ? AiAccessRefusalReason.AI_SERVICE_ACCOUNT_MISSING
                            : AiAccessRefusalReason.AI_SERVICE_ACCOUNT_INVALID,
                },
            });
            expect(f.slots.getSecrets).not.toHaveBeenCalled();
        },
    );
});

it('refuses anonymous Trino agent execution before reading the slot', async () => {
    const f = setup();
    f.organizationRules.get.mockResolvedValue({ source: 'ai_service_account' });
    await expect(
        f.service.resolvePlan({
            ...args,
            connection: trinoConnection,
            isRegisteredUser: false,
            isServiceAccount: false,
        }),
    ).rejects.toMatchObject({
        refusal: { reason: AiAccessRefusalReason.EMBED_NOT_SUPPORTED },
    });
    expect(f.slots.getSecrets).not.toHaveBeenCalled();
});

describe('ClickHouse AI service account runtime', () => {
    test.each(actorCases.slice(0, 2))(
        'resolves only slot user and password credentials for $actor',
        async (actor) => {
            const f = setup();
            f.organizationRules.get.mockResolvedValue({
                source: 'ai_service_account',
            });
            f.slots.getSecrets.mockResolvedValue({
                slot: {
                    ...slot,
                    warehouseType: WarehouseTypes.CLICKHOUSE,
                    method: 'password',
                },
                secrets: clickhouseSecrets,
            });
            const plan = await f.service.resolvePlan({
                ...args,
                ...actor,
                connection: clickhouseConnection,
            });
            expect(plan).toMatchObject({
                identity: 'ai_service_account',
                identityUuid: slot.identityUuid,
                assurances: expect.arrayContaining([
                    { kind: 'result_cache_off' },
                ]),
                credentials: {
                    ...clickhouseSecrets,
                    host: clickhouseConnection.host,
                    port: clickhouseConnection.port,
                    secure: clickhouseConnection.secure,
                    schema: clickhouseConnection.schema,
                    requireUserCredentials: false,
                },
            });
            if (plan?.identity !== 'ai_service_account')
                throw new Error('Expected slot plan');
            expect(plan.credentials).not.toHaveProperty('refreshToken');
            expect(plan.credentials).not.toHaveProperty('personalAccessToken');
            expect(plan.credentials).not.toHaveProperty('role');
            expect(plan.credentials).not.toHaveProperty('sslcert');
            expect(plan.credentials).not.toHaveProperty('sslkey');
            expect(plan.credentials).not.toHaveProperty('webIdentityAudience');
            expect(plan.credentials).not.toHaveProperty('sessionToken');
            expect(f.provider.mint).not.toHaveBeenCalled();
        },
    );
    test.each(actorCases.slice(0, 2))(
        'flag off skips stored ClickHouse rules and slots for $actor',
        async (actor) => {
            const f = setup();
            f.organizationRules.get.mockResolvedValue({
                source: 'ai_service_account',
            });
            f.slots.getSecrets.mockResolvedValue({
                slot,
                secrets: clickhouseSecrets,
            });
            f.flags.get.mockResolvedValue({ enabled: false });
            expect(
                await f.service.resolvePlan({
                    ...args,
                    ...actor,
                    connection: clickhouseConnection,
                }),
            ).toBeNull();
            expect(f.organizationRules.get).not.toHaveBeenCalled();
            expect(f.slots.getSecrets).not.toHaveBeenCalled();
            expect(f.provider.mint).not.toHaveBeenCalled();
        },
    );
    test.each(['missing', 'unreadable', 'mismatch', 'method'] as const)(
        'refuses %s slots without falling back',
        async (failure) => {
            const f = setup();
            f.organizationRules.get.mockResolvedValue({
                source: 'ai_service_account',
            });
            f.slots.getSecrets.mockResolvedValue(
                failure === 'missing'
                    ? null
                    : {
                          slot,
                          secrets:
                              failure === 'mismatch'
                                  ? secrets
                                  : clickhouseSecrets,
                      },
            );
            if (failure === 'unreadable')
                f.slots.getSecrets.mockRejectedValue(new Error('slot-secret'));
            if (failure === 'method')
                f.slots.getSecrets.mockResolvedValue({
                    slot,
                    secrets: {
                        ...clickhouseSecrets,
                        authenticationType: 'iam_role',
                    } as never,
                });
            await expect(
                f.service.resolvePlan({
                    ...args,
                    connection: clickhouseConnection,
                }),
            ).rejects.toMatchObject({
                refusal: {
                    reason:
                        failure === 'missing'
                            ? AiAccessRefusalReason.AI_SERVICE_ACCOUNT_MISSING
                            : AiAccessRefusalReason.AI_SERVICE_ACCOUNT_INVALID,
                },
            });
            expect(f.provider.mint).not.toHaveBeenCalled();
            expect(JSON.stringify(f.analytics.track.mock.calls)).not.toContain(
                'slot-secret',
            );
        },
    );
});
describe('ClickHouse slot availability', () => {
    test.each(['missing', 'method', 'type'] as const)(
        'refuses %s metadata without reading keys',
        async (failure) => {
            const f = setup();
            f.organizationRules.get.mockResolvedValue({
                source: 'ai_service_account',
            });
            f.slots.getSlot.mockResolvedValue(
                failure === 'missing'
                    ? null
                    : {
                          ...slot,
                          warehouseType:
                              failure === 'type'
                                  ? WarehouseTypes.BIGQUERY
                                  : WarehouseTypes.CLICKHOUSE,
                          method:
                              failure === 'method' ? 'iam_role' : 'password',
                      },
            );
            expect(
                await f.service.getAiAccessForUser({
                    ...args,
                    connection: clickhouseConnection,
                }),
            ).toMatchObject({
                refusal: {
                    reason:
                        failure === 'missing'
                            ? AiAccessRefusalReason.AI_SERVICE_ACCOUNT_MISSING
                            : AiAccessRefusalReason.AI_SERVICE_ACCOUNT_INVALID,
                },
            });
            expect(f.slots.getSecrets).not.toHaveBeenCalled();
        },
    );
});

it('refuses anonymous ClickHouse agent execution before reading the slot', async () => {
    const f = setup();
    f.organizationRules.get.mockResolvedValue({ source: 'ai_service_account' });
    await expect(
        f.service.resolvePlan({
            ...args,
            connection: clickhouseConnection,
            isRegisteredUser: false,
            isServiceAccount: false,
        }),
    ).rejects.toMatchObject({
        refusal: { reason: AiAccessRefusalReason.EMBED_NOT_SUPPORTED },
    });
    expect(f.slots.getSecrets).not.toHaveBeenCalled();
});

describe('preview ClickHouse AI service account inheritance', () => {
    const previewSetup = () => {
        const f = setup();
        f.organizationRules.get.mockResolvedValue({
            source: 'ai_service_account',
        });
        f.projects.getSummary.mockImplementation(async (uuid: string) => ({
            name: null,
            organizationUuid: 'org',
            type:
                uuid === 'project' ? ProjectType.PREVIEW : ProjectType.DEFAULT,
            upstreamProjectUuid: uuid === 'project' ? 'parent' : undefined,
        }));
        f.projects.getWarehouseCredentialsForBinding.mockResolvedValue(
            clickhouseConnection,
        );
        f.slots.getSecrets.mockImplementation(async (uuid: string) =>
            uuid === 'parent'
                ? {
                      slot: { ...slot, projectUuid: 'parent' },
                      secrets: clickhouseSecrets,
                  }
                : null,
        );
        return f;
    };
    test('refuses a mismatched execution destination before reading or combining any secrets', async () => {
        const f = previewSetup();
        const materialize = vi.spyOn(
            aiServiceAccountCredentialResolvers,
            'resolveCredentialSelection',
        );
        try {
            await expect(
                f.service.resolvePlan({
                    ...args,
                    connection: {
                        ...clickhouseConnection,
                        host: 'other.example.com',
                    },
                }),
            ).rejects.toMatchObject({
                inheritedFromProjectUuid: 'parent',
                refusal: {
                    reason: AiAccessRefusalReason.AI_SERVICE_ACCOUNT_INVALID,
                },
            });
            expect(
                f.projects.getWarehouseCredentialsForBinding,
            ).toHaveBeenCalledExactlyOnceWith('parent', {
                kind: 'connection',
                warehouseConnectionUuid: null,
            });
            expect(f.slots.getSecrets).not.toHaveBeenCalled();
            expect(f.slots.getSlot).not.toHaveBeenCalled();
            expect(materialize).not.toHaveBeenCalled();
            expect(f.provider.mint).not.toHaveBeenCalled();
        } finally {
            materialize.mockRestore();
        }
    });
    test('carries parent generation and keeps preview settings and actor', async () => {
        const f = previewSetup();
        expect(
            await f.service.resolvePlan({
                ...args,
                connection: {
                    ...clickhouseConnection,
                    host: clickhouseConnection.host,
                    schema: 'preview_analytics',
                },
            }),
        ).toMatchObject({
            identity: 'ai_service_account',
            identityUuid: slot.identityUuid,
            sourceProjectUuid: 'parent',
            inheritedFromProjectUuid: 'parent',
            credentials: {
                host: clickhouseConnection.host,
                schema: 'preview_analytics',
                password: clickhouseSecrets.password,
            },
            audit: { personUuid: args.userUuid },
        });
    });
    test('attributes an unreadable parent key refusal to the parent', async () => {
        const f = previewSetup();
        f.slots.getSecrets.mockRejectedValueOnce(
            new Error('broken parent key'),
        );
        await expect(
            f.service.resolvePlan({
                ...args,
                connection: clickhouseConnection,
            }),
        ).rejects.toMatchObject({
            inheritedFromProjectUuid: 'parent',
            refusal: {
                reason: AiAccessRefusalReason.AI_SERVICE_ACCOUNT_INVALID,
            },
        });
        expect(f.analytics.track).toHaveBeenCalledWith(
            expect.objectContaining({
                event: 'query.refused',
                properties: expect.objectContaining({
                    projectId: 'project',
                    inheritedFromProjectUuid: 'parent',
                }),
            }),
        );
    });
    test('reports inherited slot metadata without decrypting', async () => {
        const f = previewSetup();
        f.slots.getSlot.mockResolvedValue({
            ...slot,
            warehouseType: WarehouseTypes.CLICKHOUSE,
            method: 'password',
        });
        expect(
            await f.service.getAiAccessForUser({
                ...args,
                connection: clickhouseConnection,
            }),
        ).toMatchObject({ identity: 'ai_service_account', refusal: null });
        expect(f.slots.getSecrets).not.toHaveBeenCalled();
        expect(f.slots.getSlot).toHaveBeenLastCalledWith('parent', null);
    });
    test('does not resolve inherited credentials when the flag is off', async () => {
        const f = previewSetup();
        f.flags.get.mockResolvedValue({ enabled: false });
        expect(
            await f.service.resolvePlan({
                ...args,
                connection: clickhouseConnection,
            }),
        ).toBeNull();
        expect(f.slots.getSecrets).not.toHaveBeenCalled();
    });
    test('compares stored lineage with the current parent generation', async () => {
        const f = previewSetup();
        const history = {
            queryUuid: 'query',
            context: QueryExecutionContext.AI,
            status: QueryHistoryStatus.READY,
            requestParameters: {
                aiSignInCredentialUuid: slot.identityUuid,
                resultProducer: agentProducer(slot.identityUuid, null, {
                    uuid: slot.uuid,
                    sourceProjectUuid: 'parent',
                }),
            },
        } as QueryHistory;
        expect(
            await readAgentResults(f.service, account, 'project', history),
        ).toMatchObject({
            identityUuid: slot.identityUuid,
            sourceProjectUuid: 'parent',
        });
        f.slots.getSecrets.mockImplementation(async (uuid: string) =>
            uuid === 'parent'
                ? {
                      slot: { ...slot, identityUuid: 'replaced' },
                      secrets: clickhouseSecrets,
                  }
                : null,
        );
        await expect(
            readAgentResults(f.service, account, 'project', history),
        ).rejects.toMatchObject({
            refusal: {
                reason: AiAccessRefusalReason.RESULT_NOT_AGENT_PRODUCED,
            },
        });
    });
});

describe('result producer compatibility', () => {
    const personOwner: QueryResultProducer['credentialOwner'] = {
        kind: 'person',
        identityFingerprint: getWarehouseIdentityFingerprint(connection),
        userUuid: account.user.id,
        userWarehouseCredentialsUuid: 'personal-credential',
    };
    const owners: QueryResultProducer['credentialOwner'][] = [
        {
            kind: 'shared_connection',
            identityFingerprint: getWarehouseIdentityFingerprint(connection),
        },
        personOwner,
        { ...personOwner, userUuid: 'other-person' },
        { ...personOwner, userWarehouseCredentialsUuid: 'replacement' },
        {
            kind: 'ai_service_account',
            credentialUuid: 'slot',
            generation: 'generation',
            sourceProjectUuid: 'project',
        },
        {
            kind: 'agent_sign_in',
            userUuid: account.user.id,
            generation: 'generation',
        },
    ];
    const claim = buildAgentIdentityClaim({
        subject: { type: 'user', uuid: account.user.id },
        surface: AgentActorSurface.MCP,
        clientId: 'client',
    });
    const ready = (
        producer: QueryResultProducer | undefined,
    ): QueryHistoryWithLineage =>
        ({
            queryUuid: 'result',
            projectUuid: 'project',
            organizationUuid: 'org',
            status: QueryHistoryStatus.READY,
            context: QueryExecutionContext.EXPLORE,
            warehouseConnectionUuid: null,
            requestParameters: { resultProducer: producer },
            duckdbExecutionReferences: null,
        }) as QueryHistoryWithLineage;
    const producerFor = (
        owner: QueryResultProducer['credentialOwner'],
        agentIdentity: QueryResultProducer['agentIdentity'] = null,
    ): QueryResultProducer => ({
        version: 1,
        warehouseConnectionUuid: null,
        credentialOwner: owner,
        authMethod: testAuthMethod(agentIdentity),
        agentIdentity,
    });
    const fixture = (
        owner: QueryResultProducer['credentialOwner'],
        enabled = true,
        agentResultReadAccess: AgentResultReadAccess | null = null,
    ) => {
        const f = setup(enabled, agentResultReadAccess);
        let plan: AiExecutionPlan = markedPersonPlanMock;
        if (owner.kind === 'ai_service_account')
            plan = {
                ...aiServiceAccountPlanMock,
                credentialUuid: owner.credentialUuid,
                identityUuid: owner.generation,
                sourceProjectUuid: owner.sourceProjectUuid,
            };
        else if (owner.kind === 'agent_sign_in')
            plan = {
                ...aiExecutionPlanMock,
                identityUuid: owner.generation,
                audit: {
                    ...aiExecutionPlanMock.audit,
                    personUuid: owner.userUuid,
                },
            };
        const resolvePlan = vi.fn(async () => plan);
        Object.assign(f.service, { resolveEnabledPlan: resolvePlan });
        f.resolveWarehouseCredentials.mockResolvedValue({
            warehouseCredentials: {
                ...connection,
                ...(owner.kind === 'person'
                    ? {
                          userWarehouseCredentialsUuid:
                              owner.userWarehouseCredentialsUuid,
                      }
                    : {}),
            },
            aiPlan: null,
            warehouseConnectionUuid: null,
        });
        return { ...f, resolvePlan };
    };
    const artifactOwnerClaim = (userUuid = account.user.id) =>
        buildAgentIdentityClaim({
            subject: { type: 'user', uuid: userUuid },
            surface: AgentActorSurface.IN_APP_AGENT,
            clientId: AGENT_CLIENT_IDS[AgentActorSurface.IN_APP_AGENT],
            agentUuid: 'agent',
        });

    test.each([AgentActorSurface.IN_APP_AGENT, AgentActorSurface.SLACK_AGENT])(
        'a person reads the agent result produced for them as the agent on %s',
        async (surface) => {
            const canPersonReadAgentResult = vi
                .fn<AgentResultReadAccess['canPersonReadAgentResult']>()
                .mockResolvedValue('allowed');
            const f = fixture(owners[0], true, { canPersonReadAgentResult });
            const clientId =
                surface === AgentActorSurface.SLACK_AGENT
                    ? 'installed-app'
                    : AGENT_CLIENT_IDS[surface];
            const ownerClaim = buildAgentIdentityClaim({
                subject: { type: 'user', uuid: account.user.id },
                surface,
                clientId,
                agentUuid: 'agent',
            });
            await expect(
                f.service.assertCanReadResults(
                    account,
                    'project',
                    ready(producerFor(owners[0], ownerClaim)),
                    {
                        reader: { kind: 'person', authMethod: 'session' },
                    },
                ),
            ).resolves.not.toBeNull();
            expect(canPersonReadAgentResult).toHaveBeenCalledExactlyOnceWith({
                account,
                projectUuid: 'project',
                claim: ownerClaim,
            });
            expect(f.resolvePlan).toHaveBeenCalledWith(
                expect.objectContaining({
                    agentActor: {
                        surface,
                        clientId,
                        agentUuid: 'agent',
                    },
                }),
            );
        },
    );

    test('a person reads the derived pivot of their agent result and the pivot they built on it as a person', async () => {
        const canPersonReadAgentResult = vi
            .fn<AgentResultReadAccess['canPersonReadAgentResult']>()
            .mockResolvedValue('allowed');
        const f = fixture(owners[0], true, { canPersonReadAgentResult });
        const ownerClaim = artifactOwnerClaim();
        const pivot: QueryHistoryWithLineage = {
            ...ready(producerFor({ kind: 'derived' }, ownerClaim)),
            queryUuid: 'pivot',
            requestParameters: {
                sql: 'SELECT * FROM src',
                references: { src: 'source' },
                resultProducer: producerFor({ kind: 'derived' }, ownerClaim),
            },
            duckdbExecutionReferences: null,
        };
        f.historyModel.get.mockImplementation(async (queryUuid: string) => {
            expect(queryUuid).toBe('source');
            return {
                ...ready(producerFor(owners[0], ownerClaim)),
                queryUuid: 'source',
            };
        });
        await expect(
            f.service.assertCanReadResults(account, 'project', pivot, {
                reader: { kind: 'person', authMethod: 'session' },
            }),
        ).resolves.toBeNull();
        expect(canPersonReadAgentResult).toHaveBeenCalledOnce();
        const ownPivot: QueryHistoryWithLineage = {
            ...pivot,
            queryUuid: 'own-pivot',
            requestParameters: {
                ...pivot.requestParameters,
                resultProducer: producerFor({ kind: 'derived' }, null),
            },
        };
        await expect(
            f.service.assertCanReadResults(account, 'project', ownPivot, {
                reader: { kind: 'person', authMethod: 'session' },
            }),
        ).resolves.toBeNull();
        await expect(
            f.service.assertCanReadResults(account, 'project', ownPivot, {
                reader: {
                    kind: 'agent',
                    authMethod: 'session',
                    claim: ownerClaim,
                },
            }),
        ).rejects.toBeInstanceOf(AiAccessRefusedError);
    });

    test('another person is refused with a message that says so', async () => {
        const cases: {
            decision: AgentResultReadDecision | null;
            message: string;
        }[] = [
            {
                decision: 'other_person',
                message:
                    'An AI agent produced these results for another person. Run the query again to see them with your own access.',
            },
            {
                decision: 'agent_unavailable',
                message:
                    'These results came from an AI agent you can no longer use. Run the query again to see them with your own access.',
            },
            {
                decision: 'data_access_off',
                message:
                    "These results came from an AI agent and can no longer be read with this agent's Data Access. Run the query again to see them with your own access.",
            },
            {
                decision: null,
                message:
                    'An AI agent produced these results. Run the query again to see them with your own access.',
            },
        ];
        await Promise.all(
            cases.map(async ({ decision, message }) => {
                const f = fixture(
                    owners[0],
                    true,
                    decision === null
                        ? null
                        : {
                              canPersonReadAgentResult: vi
                                  .fn()
                                  .mockResolvedValue(decision),
                          },
                );
                const read = f.service.assertCanReadResults(
                    account,
                    'project',
                    ready(producerFor(owners[0], artifactOwnerClaim())),
                    {
                        reader: { kind: 'person', authMethod: 'session' },
                    },
                );
                await expect(read).rejects.toBeInstanceOf(AiAccessRefusedError);
                await expect(read).rejects.toMatchObject({
                    refusal: { message },
                });
            }),
        );
    });

    test('an agent acting for another person is refused', async () => {
        const f = fixture(owners[0]);
        const otherClaim = artifactOwnerClaim('other-person');
        await expect(
            f.service.assertCanReadResults(
                account,
                'project',
                ready(producerFor(owners[0], artifactOwnerClaim())),
                {
                    reader: {
                        kind: 'agent',
                        authMethod: 'session',
                        claim: otherClaim,
                    },
                },
            ),
        ).rejects.toBeInstanceOf(AiAccessRefusedError);
    });

    test('the flag-off kill switch still skips the claim check', async () => {
        const f = fixture(owners[0], false, {
            canPersonReadAgentResult: vi.fn().mockResolvedValue('other_person'),
        });
        await expect(
            f.service.assertCanReadResults(
                account,
                'project',
                ready(producerFor(owners[0], artifactOwnerClaim())),
                {
                    reader: { kind: 'person', authMethod: 'session' },
                },
            ),
        ).resolves.toBeNull();
    });

    test('an agent is refused a person-produced result with a message that says so', async () => {
        const f = fixture(owners[0]);
        const read = f.service.assertCanReadResults(
            account,
            'project',
            ready(producerFor(owners[0], null)),
            {
                reader: {
                    kind: 'agent',
                    authMethod: 'session',
                    claim: artifactOwnerClaim(),
                },
            },
        );
        await expect(read).rejects.toBeInstanceOf(AiAccessRefusedError);
        await expect(read).rejects.toMatchObject({
            refusal: {
                message:
                    'A person produced these results, so the agent cannot reuse them. Run the query again through the agent.',
            },
        });
    });

    test.each(
        [
            AgentActorSurface.IN_APP_AGENT,
            AgentActorSurface.SLACK_AGENT,
            AgentActorSurface.MCP,
        ].flatMap((surface) =>
            [
                'same',
                'other-agent',
                'other-surface',
                'missing-producer-agent',
                'missing-reader-agent',
                'legacy-producer',
            ].map((change) => ({ surface, change })),
        ),
    )(
        'per-agent compatibility for $surface with $change',
        async ({ surface, change }) => {
            const f = fixture(owners[0]);
            const readerClaim = buildAgentIdentityClaim({
                subject: { type: 'user', uuid: account.user.id },
                surface,
                clientId: 'client',
                agentUuid: surface === AgentActorSurface.MCP ? null : 'agent',
            });
            const storedClaim = structuredClone(readerClaim);
            if (change === 'other-agent') {
                if (surface === AgentActorSurface.MCP) {
                    storedClaim.act.client_id = 'other-client';
                    storedClaim.act.sub = `${surface}:other-client`;
                } else storedClaim.act.agent_uuid = 'other-agent';
            }
            if (change === 'other-surface')
                storedClaim.act.surface =
                    surface === AgentActorSurface.SLACK_AGENT
                        ? AgentActorSurface.IN_APP_AGENT
                        : AgentActorSurface.SLACK_AGENT;
            if (change === 'missing-producer-agent')
                storedClaim.act.agent_uuid = null;
            if (change === 'missing-reader-agent')
                readerClaim.act.agent_uuid = null;
            if (change === 'legacy-producer')
                Reflect.deleteProperty(storedClaim.act, 'agent_uuid');
            const allowed =
                change === 'same' ||
                (surface === AgentActorSurface.MCP &&
                    [
                        'missing-producer-agent',
                        'missing-reader-agent',
                        'legacy-producer',
                    ].includes(change));
            const read = f.service.assertCanReadResults(
                account,
                'project',
                ready(producerFor(owners[0], storedClaim)),
                {
                    reader: {
                        kind: 'agent',
                        authMethod: testAuthMethod(readerClaim),
                        claim: readerClaim,
                    },
                },
            );
            if (allowed) await expect(read).resolves.not.toBeNull();
            else
                await expect(read).rejects.toBeInstanceOf(AiAccessRefusedError);
        },
    );
    test.each(
        [
            AgentActorSurface.IN_APP_AGENT,
            AgentActorSurface.SLACK_AGENT,
            AgentActorSurface.MCP,
        ].flatMap((surface) =>
            ['flag-off', 'kill-switch'].map((gate) => ({ surface, gate })),
        ),
    )(
        '$gate disables per-agent producer comparison for $surface',
        async ({ surface, gate }) => {
            const f = fixture(owners[0], gate !== 'kill-switch');
            if (gate === 'flag-off')
                f.flags.get.mockResolvedValue({ enabled: false });
            const readerClaim = buildAgentIdentityClaim({
                subject: claim.subject,
                surface,
                clientId: 'client',
                agentUuid: 'reader-agent',
            });
            const storedClaim = buildAgentIdentityClaim({
                subject: claim.subject,
                surface,
                clientId: 'other-client',
                agentUuid: null,
            });
            await expect(
                f.service.assertCanReadResults(
                    account,
                    'project',
                    ready(producerFor(owners[0], storedClaim)),
                    {
                        reader: {
                            kind: 'agent',
                            authMethod: testAuthMethod(readerClaim),
                            claim: readerClaim,
                        },
                    },
                ),
            ).resolves.toBeDefined();
        },
    );
    test.each(
        [owners[0], personOwner].flatMap((readerOwner) =>
            owners.flatMap((producerOwner) =>
                [null, claim].map((agentIdentity) => ({
                    readerOwner,
                    producerOwner,
                    agentIdentity,
                })),
            ),
        ),
    )(
        'person $readerOwner.kind reads producer $producerOwner.kind with claim $agentIdentity',
        async ({ readerOwner, producerOwner, agentIdentity }) => {
            const f = fixture(readerOwner);
            const read = f.service.assertCanReadResults(
                account,
                'project',
                ready(producerFor(producerOwner, agentIdentity)),
                {
                    reader: { kind: 'person', authMethod: 'session' },
                    agentProducedOnly: true,
                },
            );
            if (readerOwner === producerOwner && agentIdentity === null)
                await expect(read).resolves.toBeNull();
            else
                await expect(read).rejects.toBeInstanceOf(AiAccessRefusedError);
            expect(f.resolvePlan).not.toHaveBeenCalled();
        },
    );
    test.each(
        [owners[0], personOwner, owners[4], owners[5]].flatMap((owner) =>
            [
                'same',
                'other-client',
                'other-subject',
                'missing-claim',
                'pat-producer',
                'other-owner',
                'other-connection',
                'missing-descriptor',
                'other-generation',
                'other-source',
            ].map((change) => ({ owner, change })),
        ),
    )('agent $owner.kind checks $change', async ({ owner, change }) => {
        const f = fixture(owner);
        let producer: QueryResultProducer | undefined = producerFor(
            owner,
            claim,
        );
        if (change === 'other-client')
            producer.agentIdentity = buildAgentIdentityClaim({
                subject: claim.subject,
                surface: claim.act.surface,
                clientId: 'other-client',
            });
        if (change === 'other-subject')
            producer.agentIdentity = buildAgentIdentityClaim({
                subject: { type: 'user', uuid: 'other' },
                surface: claim.act.surface,
                clientId: claim.act.client_id,
            });
        if (change === 'missing-claim') producer.agentIdentity = null;
        if (change === 'pat-producer')
            producer.agentIdentity = buildAgentIdentityClaim({
                subject: claim.subject,
                surface: claim.act.surface,
                clientId: null,
            });
        if (change === 'other-owner')
            producer.credentialOwner =
                owner.kind === 'shared_connection' ? personOwner : owners[0];
        if (change === 'other-connection')
            producer.warehouseConnectionUuid = 'other';
        if (change === 'missing-descriptor') producer = undefined;
        if (change === 'other-generation' && producer)
            producer.credentialOwner =
                owner.kind === 'ai_service_account' ||
                owner.kind === 'agent_sign_in'
                    ? { ...owner, generation: 'replacement' }
                    : {
                          ...personOwner,
                          userWarehouseCredentialsUuid: 'replacement',
                      };
        if (change === 'other-source' && producer)
            producer.credentialOwner =
                owner.kind === 'ai_service_account'
                    ? { ...owner, sourceProjectUuid: 'other' }
                    : { ...personOwner, userUuid: 'other' };
        const row = ready(producer);
        if (
            owner.kind === 'ai_service_account' ||
            owner.kind === 'agent_sign_in'
        )
            row.requestParameters.aiSignInCredentialUuid = owner.generation;
        const read = f.service.assertCanReadResults(account, 'project', row, {
            reader: { kind: 'agent', claim, authMethod: testAuthMethod(claim) },
        });
        if (change === 'same') await expect(read).resolves.not.toBeNull();
        else await expect(read).rejects.toBeInstanceOf(AiAccessRefusedError);
    });
    test.each(
        [owners[0], personOwner, owners[4], owners[5]].flatMap((owner) =>
            ['own', 'human', 'oauth-producer', 'oauth-reader'].map(
                (scenario) => ({ owner, scenario }),
            ),
        ),
    )(
        'PAT MCP result compatibility with $owner.kind: $scenario',
        async ({ owner, scenario }) => {
            const f = fixture(owner);
            const pat = buildAgentIdentityClaim({
                subject: claim.subject,
                surface: AgentActorSurface.MCP,
                clientId: null,
            });
            let producerClaim = pat;
            if (scenario === 'oauth-producer') producerClaim = claim;
            const row = ready(
                producerFor(owner, scenario === 'human' ? null : producerClaim),
            );
            if (
                owner.kind === 'ai_service_account' ||
                owner.kind === 'agent_sign_in'
            )
                row.requestParameters.aiSignInCredentialUuid = owner.generation;
            const read = f.service.assertCanReadResults(
                account,
                'project',
                row,
                {
                    reader: {
                        kind: 'agent',
                        authMethod:
                            scenario === 'oauth-reader' ? 'oauth' : 'pat',
                        claim: scenario === 'oauth-reader' ? claim : pat,
                    },
                },
            );
            if (scenario === 'own') await expect(read).resolves.toBeDefined();
            else
                await expect(read).rejects.toBeInstanceOf(AiAccessRefusedError);
        },
    );
    test.each(['derived', 'no_warehouse_data'] as const)(
        'PAT MCP reads its own %s root and refuses an OAuth root',
        async (kind) => {
            const f = fixture(owners[0]);
            const pat = buildAgentIdentityClaim({
                subject: claim.subject,
                surface: AgentActorSurface.MCP,
                clientId: null,
            });
            const row = ready(producerFor({ kind }, pat));
            if (kind === 'derived') {
                row.duckdbExecutionReferences = { source: 'source' };
                f.historyModel.get.mockResolvedValue({
                    ...ready(producerFor(owners[0], pat)),
                    queryUuid: 'source',
                });
            }
            const options = {
                reader: {
                    kind: 'agent' as const,
                    authMethod: 'pat' as const,
                    claim: pat,
                },
                authorizeNode: vi.fn(async () => undefined),
            };
            await expect(
                f.service.assertCanReadResults(
                    account,
                    'project',
                    row,
                    options,
                ),
            ).resolves.toBeDefined();
            expect(options.authorizeNode).toHaveBeenCalledTimes(
                kind === 'derived' ? 2 : 1,
            );
            row.requestParameters.resultProducer!.agentIdentity = claim;
            await expect(
                f.service.assertCanReadResults(
                    account,
                    'project',
                    row,
                    options,
                ),
            ).rejects.toBeInstanceOf(AiAccessRefusedError);
        },
    );
    test.each([false, true])(
        'kill switch keeps legacy AI generation protection for person readers, derived=%s',
        async (derived) => {
            const f = fixture(owners[4], false);
            const row = ready(undefined);
            row.context = QueryExecutionContext.AI;
            row.requestParameters.aiSignInCredentialUuid = 'old-generation';
            if (derived) row.duckdbExecutionReferences = {};
            const authorizeNode = vi.fn(async () => undefined);
            await expect(
                f.service.assertCanReadResults(account, 'project', row, {
                    reader: { kind: 'person', authMethod: 'session' },
                    authorizeNode,
                    agentProducedOnly: true,
                }),
            ).rejects.toBeInstanceOf(AiAccessRefusedError);
            expect(f.resolvePlan).toHaveBeenCalledOnce();
            expect(authorizeNode).toHaveBeenCalledOnce();
        },
    );

    test.each(['person', 'agent'] as const)(
        'kill switch disables producer comparisons for a %s but still authorizes the node',
        async (kind) => {
            const f = fixture(owners[0], false);
            const row = ready(producerFor(personOwner));
            const authorizeNode = vi.fn(async () => undefined);
            await f.service.assertCanReadResults(account, 'project', row, {
                reader:
                    kind === 'person'
                        ? { kind, authMethod: 'session' }
                        : { kind, claim, authMethod: testAuthMethod(claim) },
                authorizeNode,
            });
            expect(authorizeNode).toHaveBeenCalledWith(row);
            expect(f.resolveWarehouseCredentials).not.toHaveBeenCalled();
        },
    );

    test.each(['shared_connection', 'person'] as const)(
        'an in-place warehouse identity replacement invalidates %s results',
        async (kind) => {
            const owner = kind === 'person' ? personOwner : owners[0];
            const f = fixture(owner);
            const credentials = {
                ...connection,
                userWarehouseCredentialsUuid:
                    kind === 'person' ? 'personal-credential' : undefined,
            };
            f.resolveWarehouseCredentials.mockResolvedValue({
                warehouseCredentials: credentials,
                aiPlan: null,
                warehouseConnectionUuid: null,
            });
            const row = ready(producerFor(owner));
            await expect(
                f.service.assertCanReadResults(account, 'project', row, {
                    reader: { kind: 'person', authMethod: 'session' },
                }),
            ).resolves.toBeNull();
            credentials.user = 'restricted-user';
            await expect(
                f.service.assertCanReadResults(account, 'project', row, {
                    reader: { kind: 'person', authMethod: 'session' },
                }),
            ).rejects.toBeInstanceOf(AiAccessRefusedError);
            expect(
                row.requestParameters.resultProducer!.warehouseConnectionUuid,
            ).toBeNull();
            if (owner.kind === 'person')
                expect(owner.userWarehouseCredentialsUuid).toBe(
                    credentials.userWarehouseCredentialsUuid,
                );
        },
    );

    test.each(['shared_connection', 'person'] as const)(
        'opaque %s results survive token refresh but refuse an in-place edit',
        async (kind) => {
            const f = fixture(kind === 'person' ? personOwner : owners[0]);
            let credentials = {
                ...withNewWarehouseCredentialVersion({
                    type: WarehouseTypes.DATABRICKS,
                    serverHostName: 'warehouse',
                    httpPath: 'path',
                    database: 'db',
                    personalAccessToken: 'private-token',
                    token: 'access-token',
                    refreshToken: 'refresh-token',
                } as CreateWarehouseCredentials),
                userWarehouseCredentialsUuid:
                    kind === 'person' ? 'personal-credential' : undefined,
            };
            const resolved = () => ({
                warehouseCredentials: credentials,
                aiPlan: null,
                warehouseConnectionUuid: null,
            });
            f.resolveWarehouseCredentials.mockImplementation(async () =>
                resolved(),
            );
            const row = ready(
                WarehouseClientFactory.getResultProducer(
                    resolved(),
                    account.user.id,
                    null,
                    'entitlement',
                    testAuthMethod(null),
                ),
            );
            const read = () =>
                f.service.assertCanReadResults(account, 'project', row, {
                    reader: { kind: 'person', authMethod: 'session' },
                });
            await expect(read()).resolves.toBeNull();
            credentials = {
                ...credentials,
                ...{ token: 'new-access', refreshToken: 'new-refresh' },
            };
            await expect(read()).resolves.toBeNull();
            credentials = withNewWarehouseCredentialVersion(credentials);
            await expect(read()).rejects.toBeInstanceOf(AiAccessRefusedError);
        },
    );

    test.each(['derived', 'no_warehouse_data'] as const)(
        '%s roots require their own agent claim even when all leaves match',
        async (kind) => {
            const f = fixture(owners[0]);
            const root = ready(producerFor({ kind }));
            if (kind === 'derived') {
                root.duckdbExecutionReferences = { leaf: 'leaf' };
                f.historyModel.get.mockResolvedValue({
                    ...ready(producerFor(owners[0], claim)),
                    queryUuid: 'leaf',
                });
            }
            await [
                null,
                { ...claim, act: { ...claim.act, client_id: 'other-client' } },
            ].reduce(async (previous, rootClaim) => {
                await previous;
                root.requestParameters.resultProducer!.agentIdentity =
                    rootClaim;
                await expect(
                    f.service.assertCanReadResults(account, 'project', root, {
                        reader: {
                            kind: 'agent',
                            claim,
                            authMethod: testAuthMethod(claim),
                        },
                    }),
                ).rejects.toBeInstanceOf(AiAccessRefusedError);
            }, Promise.resolve());
            root.requestParameters.resultProducer!.agentIdentity = claim;
            root.requestParameters.resultProducer!.authMethod =
                testAuthMethod(claim);
            await expect(
                f.service.assertCanReadResults(account, 'project', root, {
                    reader: {
                        kind: 'agent',
                        claim,
                        authMethod: testAuthMethod(claim),
                    },
                }),
            ).resolves.toBeNull();
        },
    );

    test.each([true, false])(
        'entitlement comparison remains active with producer checks=%s',
        async (checks) => {
            const f = fixture(owners[0]);
            Object.assign(f.service, {
                lightdashConfig: {
                    ...lightdashConfigMock,
                    ai: {
                        ...lightdashConfigMock.ai,
                        agentResultIdentityCheckEnabled: checks,
                    },
                },
            });
            const row = ready({
                ...producerFor({ kind: 'no_warehouse_data' }),
                entitlementFingerprint: 'before',
            });
            const authorizeNode = vi.fn(async () => undefined);
            await expect(
                f.service.assertCanReadResults(account, 'project', row, {
                    reader: { kind: 'person', authMethod: 'session' },
                    authorizeNode,
                    entitlementFingerprint: async () => ({
                        current: 'after',
                        valueOrderDependent: 'after-old',
                    }),
                }),
            ).rejects.toBeInstanceOf(AiAccessRefusedError);
            expect(authorizeNode).toHaveBeenCalledOnce();
        },
    );

    describe('entitlement comparison when agent identity is off', () => {
        const read = (
            identityEnabled: boolean,
            requestFingerprint: string | null,
            producerFingerprint: string | null,
        ) => {
            const f = fixture(owners[0]);
            const authorizeNode = vi.fn(async () => undefined);
            const row = ready({
                ...producerFor(owners[0]),
                entitlementFingerprint: producerFingerprint,
            });
            row.requestParameters.resultEntitlementFingerprint =
                requestFingerprint;
            return {
                authorizeNode,
                result: f.service.assertCanReadResults(
                    account,
                    'project',
                    row,
                    {
                        reader: { kind: 'person', authMethod: 'session' },
                        authorizeNode,
                        identityEnabled,
                        validateCurrentAccessWhenIdentityDisabled: true,
                        entitlementFingerprint: async () => ({
                            current: 'now',
                            valueOrderDependent: 'now-old',
                        }),
                    },
                ),
            };
        };

        test('reads a finished result stamped with the current fingerprint', async () => {
            const { result, authorizeNode } = read(false, 'now', 'now');
            await expect(result).resolves.toBeNull();
            expect(authorizeNode).toHaveBeenCalledOnce();
        });

        test('compares the row stamp when a shared cache hit kept another producer', async () => {
            await expect(
                read(false, 'now', 'someone-else').result,
            ).resolves.toBeNull();
        });

        test.each([
            ['a row stamp that no longer matches', 'before', 'now'],
            ['a producer fingerprint that no longer matches', null, 'before'],
            ['no fingerprint at all', null, null],
        ] as const)('refuses %s', async (_, request, producer) => {
            await expect(
                read(false, request, producer).result,
            ).rejects.toBeInstanceOf(AiAccessRefusedError);
        });

        test('compares the producer fingerprint when identity is on', async () => {
            await expect(
                read(true, 'now', 'before').result,
            ).rejects.toBeInstanceOf(AiAccessRefusedError);
        });
    });

    test('a derived descriptor without sources fails closed', async () => {
        const f = fixture(owners[0]);
        await expect(
            f.service.assertCanReadResults(
                account,
                'project',
                ready(producerFor({ kind: 'derived' })),
                { reader: { kind: 'person', authMethod: 'session' } },
            ),
        ).rejects.toBeInstanceOf(AiAccessRefusedError);
    });

    test('kill switch keeps a refused AI plan refused for a person reader', async () => {
        const f = fixture(owners[4], false);
        f.resolvePlan.mockRejectedValue(
            new AiAccessRefusedError(
                AiAccessRefusalReason.AI_SERVICE_ACCOUNT_MISSING,
            ),
        );
        const row = ready(undefined);
        row.requestParameters.aiSignInCredentialUuid = 'generation';
        await expect(
            f.service.assertCanReadResults(account, 'project', row, {
                reader: { kind: 'person', authMethod: 'session' },
                agentProducedOnly: true,
            }),
        ).rejects.toMatchObject({
            refusal: {
                reason: AiAccessRefusalReason.AI_SERVICE_ACCOUNT_MISSING,
            },
        });
    });

    test.each(['shared_connection', 'person'] as const)(
        'derived results check every source owner: %s',
        async (kind) => {
            const f = fixture(owners[0]);
            const root = ready(producerFor({ kind: 'derived' }));
            root.warehouseConnectionUuid = 'unrelated-connection';
            root.duckdbExecutionReferences = {
                first: 'first',
                second: 'second',
            };
            f.historyModel.get.mockImplementation(async (uuid: string) => ({
                ...ready(
                    producerFor(
                        uuid === 'first' || kind === 'shared_connection'
                            ? owners[0]
                            : personOwner,
                    ),
                ),
                queryUuid: uuid,
            }));
            const authorizeNode = vi.fn(async () => undefined);
            const read = f.service.assertCanReadResults(
                account,
                'project',
                root,
                {
                    reader: { kind: 'person', authMethod: 'session' },
                    authorizeNode,
                },
            );
            if (kind === 'shared_connection')
                await expect(read).resolves.toBeNull();
            else
                await expect(read).rejects.toBeInstanceOf(AiAccessRefusedError);
            expect(authorizeNode).toHaveBeenCalledTimes(3);
        },
    );

    test('static results need current access without resolving warehouse credentials', async () => {
        const f = fixture(owners[0]);
        const row = ready(producerFor({ kind: 'no_warehouse_data' }));
        const authorizeNode = vi.fn(async () => undefined);
        await expect(
            f.service.assertCanReadResults(account, 'project', row, {
                reader: { kind: 'person', authMethod: 'session' },
                authorizeNode,
            }),
        ).resolves.toBeNull();
        expect(authorizeNode).toHaveBeenCalledOnce();
        expect(f.resolveWarehouseCredentials).not.toHaveBeenCalled();
        expect(f.resolvePlan).not.toHaveBeenCalled();
    });

    describe('unfinished DuckDB steps in a project without a warehouse', () => {
        // A live explore's result, then a DuckDB step on it, then a DuckDB step on that one
        const pipeline = (
            producer: (kind: 'derived') => QueryResultProducer | undefined = (
                kind,
            ) => producerFor({ kind }),
        ) => {
            const live: QueryHistoryWithLineage = {
                ...ready(producerFor({ kind: 'no_warehouse_data' })),
                queryUuid: 'live',
            };
            const step = (
                queryUuid: string,
                source: string,
            ): QueryHistoryWithLineage => ({
                ...ready(producer('derived')),
                queryUuid,
                status: QueryHistoryStatus.EXECUTING,
                duckdbExecutionReferences: { source },
            });
            return {
                live,
                first: step('first', 'live'),
                second: step('second', 'first'),
            };
        };
        const withoutWarehouse = () => {
            const f = fixture(owners[0]);
            f.projects.getWarehouseCredentialsForBinding.mockRejectedValue(
                new NotFoundError(
                    'Cannot find any warehouse credentials for project.',
                ),
            );
            return f;
        };

        test('a step reading a step still running needs no warehouse credentials', async () => {
            const f = withoutWarehouse();
            const { live, first, second } = pipeline();
            const byUuid: Record<string, QueryHistoryWithLineage> = {
                live,
                first,
            };
            f.historyModel.get.mockImplementation(
                async (uuid: string) => byUuid[uuid],
            );
            f.historyModel.getDuckdbExecution.mockImplementation(
                async (uuid: string) =>
                    byUuid[uuid]?.duckdbExecutionReferences
                        ? {
                              references:
                                  byUuid[uuid].duckdbExecutionReferences,
                          }
                        : null,
            );

            await expect(
                f.service.assertCanReadResults(account, 'project', second, {
                    reader: { kind: 'person', authMethod: 'session' },
                    authorizeNode: vi.fn(async () => undefined),
                }),
            ).resolves.toBeNull();
            expect(
                f.projects.getWarehouseCredentialsForBinding,
            ).not.toHaveBeenCalled();
        });

        test('a running step without its producer is read as a warehouse query', async () => {
            const f = withoutWarehouse();
            const { first } = pipeline(() => undefined);

            await expect(
                f.service.assertCanReadResults(
                    account,
                    'project',
                    { ...first, duckdbExecutionReferences: {} },
                    {
                        reader: { kind: 'person', authMethod: 'session' },
                        authorizeNode: vi.fn(async () => undefined),
                    },
                ),
            ).rejects.toBeInstanceOf(NotFoundError);
            expect(
                f.projects.getWarehouseCredentialsForBinding,
            ).toHaveBeenCalledOnce();
        });
    });

    test('caller-declared MCP context does not establish an agent reader', () => {
        expect(
            buildResultReader(
                account,
                QueryExecutionContext.MCP_RUN_SQL,
                QuerySurface.MCP,
            ),
        ).toEqual({ kind: 'person', authMethod: 'session' });
    });
    test.each([true, false])(
        'missing provenance with rollout enabled=%s',
        async (enabled) => {
            const f = fixture(owners[0]);
            f.flags.get.mockResolvedValue({ enabled });
            const read = f.service.assertCanReadResults(
                account,
                'project',
                ready(undefined),
                { agentProducedOnly: true },
            );
            if (enabled)
                await expect(read).rejects.toMatchObject({
                    refusal: {
                        reason: AiAccessRefusalReason.RESULT_NOT_AGENT_PRODUCED,
                        message: expect.stringContaining('Run the query again'),
                    },
                });
            else await expect(read).resolves.toBeNull();
        },
    );
    test('the kill switch bypasses comparisons but cannot bypass access', async () => {
        const f = fixture(owners[0], false);
        await expect(
            f.service.assertCanReadResults(
                account,
                'project',
                ready(undefined),
            ),
        ).resolves.toBeNull();
        const authorizeNode = vi.fn(async () => {
            throw new ForbiddenError();
        });
        await expect(
            f.service.assertCanReadResults(
                account,
                'project',
                ready(undefined),
                { authorizeNode },
            ),
        ).rejects.toBeInstanceOf(ForbiddenError);
        expect(authorizeNode).toHaveBeenCalledOnce();
    });
    test('checks person provenance on every ancestor despite agentProducedOnly', async () => {
        const f = fixture(owners[0]);
        const root = ready(producerFor(owners[0]));
        root.duckdbExecutionReferences = { source: 'ancestor' };
        f.historyModel.get.mockResolvedValue({
            ...ready(producerFor(personOwner)),
            queryUuid: 'ancestor',
        });
        await expect(
            f.service.assertCanReadResults(account, 'project', root, {
                agentProducedOnly: true,
            }),
        ).rejects.toBeInstanceOf(AiAccessRefusedError);
    });
});

test.each(['marked_person', 'ai_service_account', 'agent_sign_in'] as const)(
    'an authenticated connection retains the %s warehouse rule',
    async (source) => {
        const f = setup();
        f.organizationRules.get.mockResolvedValue({ source });
        f.slots.getSecrets.mockResolvedValue({
            slot: {
                uuid: 'slot',
                identityUuid: 'generation',
                warehouseType: WarehouseTypes.SNOWFLAKE,
            } as AiServiceAccountSlot,
            secrets: snowflakeSecrets,
        });
        const auth = setupGrantAuthentication({
            ...sessionUser,
            userUuid: 'user',
            organizationUuid: 'org',
        });
        auth.downstream.mockImplementation(async () => {
            const context = connectionContextFromAccount(auth.req.account!, {
                organizationUuid: 'org',
                queryContext: QueryExecutionContext.CLI,
            });
            const plan = await f.service.resolvePlan({
                ...args,
                connection: snowflake,
                agentIdentity: context.agentIdentity ?? null,
                context: QueryExecutionContext.CLI,
                evaluation: { kind: 'query', surface: QuerySurface.CLI },
            });
            expect(plan).toMatchObject({
                identity:
                    source === 'agent_sign_in' ? 'connected_person' : source,
                agentIdentity: {
                    subject: { type: 'user', uuid: 'user' },
                    act: {
                        agent_connection_grant: {
                            grantUuid: 'grant',
                            revision: 1,
                        },
                    },
                },
            });
        });
        expect(await auth.run(allowApiKeyAuthentication)).toEqual({
            status: 200,
            error: undefined,
        });
    },
);
