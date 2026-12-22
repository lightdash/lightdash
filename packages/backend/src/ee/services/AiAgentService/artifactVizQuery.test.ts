import { Ability } from '@casl/ability';
import {
    AiAccessRefusalReason,
    AiAccessRefusedError,
    MergeJoinType,
    type AnonymousAccount,
    type PossibleAbilities,
    type SessionUser,
} from '@lightdash/common';
import {
    metricQueryMock,
    validExplore,
} from '../../../services/ProjectService/ProjectService.mock';
import { AiAgentService } from './AiAgentService';

vi.mock('../ai/AiAgentMcpRuntimeClient', () => ({
    AiAgentMcpRuntimeClient: vi
        .fn()
        // eslint-disable-next-line prefer-arrow-callback
        .mockImplementation(function MockAiAgentMcpRuntimeClient() {
            return {};
        }),
}));

const user = {
    userUuid: 'user-uuid',
    organizationUuid: 'org-uuid',
    userId: 1,
    ability: {
        can: () => true,
        cannot: () => false,
        relevantRuleFor: () => ({ inverted: false }),
        rules: [],
    },
    abilityRules: [],
} as unknown as SessionUser;

const account = {
    authentication: {
        data: {
            content: { type: 'aiAgent', agentUuid: 'agent-uuid' },
            writeActions: { spaceUuid: 'space-uuid' },
        },
    },
    embedWriteUser: user,
    embedWriteContext: { canUseAiAgent: true },
    embed: {
        projectUuid: 'project-uuid',
        organization: { organizationUuid: 'org-uuid' },
    },
    access: { controls: { userAttributes: { tenant_id: 'tenant-a' } } },
    organization: { organizationUuid: 'org-uuid' },
    user: { id: 'viewer-1', ability: new Ability<PossibleAbilities>([]) },
    isJwtUser: () => true,
    isAnonymousUser: () => true,
} as unknown as AnonymousAccount;

const config = {
    title: 'Orders',
    description: 'Orders by tenant',
    queryConfig: {
        exploreName: validExplore.name,
        dimensions: metricQueryMock.dimensions,
        metrics: metricQueryMock.metrics,
        sorts: [],
        limit: null,
        parameters: null,
        customMetrics: null,
        tableCalculations: null,
        filters: null,
    },
    chartConfig: null,
};

const dimension = validExplore.tables.a.dimensions.dim1;
const query = {
    queryUuid: 'query-uuid',
    fields: {
        a_dim1: { ...dimension, sql: '${TABLE}.dim1', compiledSql: '"a".dim1' },
    },
};
const redactedQuery = {
    ...query,
    fields: { a_dim1: expect.objectContaining({ sql: '', compiledSql: '' }) },
};

const buildService = () => {
    const aiAgentModel = {
        findSlackPrompt: vi.fn().mockResolvedValue(undefined),
        findWebAppPrompt: vi.fn().mockResolvedValue(undefined),
        getAgent: vi.fn().mockResolvedValue({
            uuid: 'agent-uuid',
            name: 'Agent',
            organizationUuid: 'org-uuid',
            projectUuid: 'project-uuid',
            spaceAccess: ['space-uuid'],
        }),
        getArtifact: vi.fn().mockResolvedValue({
            threadUuid: 'thread-uuid',
            artifactType: 'chart',
            chartConfig: { source: 'semantic', config },
        }),
        findThread: vi.fn().mockResolvedValue({
            organizationUuid: 'org-uuid',
            projectUuid: 'project-uuid',
            agentUuid: 'agent-uuid',
        }),
        getThread: vi.fn().mockResolvedValue({ user: { uuid: 'user-uuid' } }),
        isWebAppThreadInEmbedScope: vi.fn().mockResolvedValue(true),
    };
    const asyncQueryService = {
        bindQueryToArtifact: vi.fn(),
        executeAsyncMetricQuery: vi.fn().mockResolvedValue(query),
        executeAsyncMergeQuery: vi
            .fn()
            .mockResolvedValue({ outcome: 'success', query }),
    };
    const featureFlagService = {
        get: vi.fn().mockResolvedValue({ enabled: true }),
    };
    const service = new AiAgentService({
        projectModel: { getSummaries: vi.fn().mockResolvedValue([]) },
        projectService: {
            canAccessAnalyticsProject: vi.fn().mockResolvedValue(true),
        },
        aiAgentModel,
        asyncQueryService,
        aiAgentToolsService: {
            getExplore: vi.fn().mockResolvedValue(validExplore),
        },
        featureFlagService,
        analytics: { track: vi.fn() },
        lightdashConfig: { ai: { copilot: { maxQueryLimit: 5000 } } },
    } as unknown as ConstructorParameters<typeof AiAgentService>[0]);
    return { service, aiAgentModel, asyncQueryService };
};

const artifactArgs = [
    'project-uuid',
    'agent-uuid',
    'artifact-uuid',
    'version-uuid',
] as const;

describe.each([
    {
        embedded: true,
        userAttributes: { tenant_id: 'tenant-a' },
        intrinsicUserAttributes: { email: 'viewer@customer.com' },
    },
    { embedded: true, userAttributes: {}, intrinsicUserAttributes: {} },
    {
        embedded: false,
        userAttributes: undefined,
        intrinsicUserAttributes: undefined,
    },
])(
    'AI artifact visualization user attributes ($embedded, $userAttributes)',
    ({ embedded, userAttributes, intrinsicUserAttributes }) => {
        const viewerAccount = {
            ...account,
            access: {
                ...account.access,
                controls: { userAttributes, intrinsicUserAttributes },
            },
        } as AnonymousAccount;
        const options = {
            projectUuid: 'project-uuid',
            agentUuid: 'agent-uuid',
            artifactUuid: 'artifact-uuid',
            versionUuid: 'version-uuid',
        };

        it.each(['chart', 'dashboard'] as const)(
            'executes %s charts with viewer user attribute overrides',
            async (artifactType) => {
                const { service, aiAgentModel, asyncQueryService } =
                    buildService();
                if (artifactType === 'dashboard') {
                    aiAgentModel.getArtifact.mockResolvedValue({
                        threadUuid: 'thread-uuid',
                        artifactType,
                        dashboardConfig: {
                            title: 'Dashboard',
                            description: 'Orders',
                            visualizations: [config, config],
                        },
                    });
                }

                let result;
                if (artifactType === 'dashboard') {
                    result = embedded
                        ? await service.getEmbedDashboardArtifactChartVizQuery(
                              viewerAccount,
                              ...artifactArgs,
                              0,
                          )
                        : await service.getDashboardArtifactChartVizQuery(
                              user,
                              { ...options, chartIndex: 0 },
                          );
                } else {
                    result = embedded
                        ? await service.getEmbedArtifactVizQuery(
                              viewerAccount,
                              ...artifactArgs,
                          )
                        : await service.getArtifactVizQuery(user, options);
                }

                expect(result).toEqual(
                    expect.objectContaining({
                        query: embedded ? redactedQuery : query,
                    }),
                );
                expect(
                    asyncQueryService.executeAsyncMetricQuery,
                ).toHaveBeenCalledWith(
                    expect.objectContaining({
                        userAttributeOverrides: userAttributes,
                        intrinsicUserAttributeOverrides:
                            intrinsicUserAttributes,
                        authority: embedded
                            ? {
                                  kind: 'request',
                                  embedViewerAccountId: viewerAccount.user.id,
                              }
                            : { kind: 'request' },
                    }),
                );
            },
        );
        it('executes merge charts with viewer user attribute overrides', async () => {
            const { service, aiAgentModel, asyncQueryService } = buildService();
            aiAgentModel.getArtifact.mockResolvedValue({
                threadUuid: 'thread-uuid',
                artifactType: 'chart',
                chartConfig: {
                    source: 'merge',
                    schemaVersion: 1,
                    config: {
                        ...config,
                        mergeConfig: {
                            primarySourceId: 'primary',
                            additionalSources: [
                                {
                                    id: 'comparison',
                                    queryConfig: config.queryConfig,
                                },
                            ],
                            joinKey: [
                                {
                                    name: 'key',
                                    fields: [
                                        {
                                            sourceId: 'primary',
                                            fieldId: 'a_dim1',
                                        },
                                        {
                                            sourceId: 'comparison',
                                            fieldId: 'a_dim1',
                                        },
                                    ],
                                },
                            ],
                            joinType: MergeJoinType.FULL,
                        },
                    },
                },
            });

            const result = embedded
                ? await service.getEmbedArtifactVizQuery(
                      viewerAccount,
                      ...artifactArgs,
                  )
                : await service.getArtifactVizQuery(user, options);

            expect(result).toEqual(
                expect.objectContaining({
                    query: embedded ? redactedQuery : query,
                }),
            );
            expect(
                asyncQueryService.executeAsyncMergeQuery,
            ).toHaveBeenCalledWith(
                expect.objectContaining({
                    userAttributeOverrides: userAttributes,
                    intrinsicUserAttributeOverrides: intrinsicUserAttributes,
                    authority: embedded
                        ? {
                              kind: 'request',
                              embedViewerAccountId: viewerAccount.user.id,
                          }
                        : { kind: 'request' },
                }),
            );
        });
    },
);

describe('AI artifact visualization SQL redaction', () => {
    it('keeps field SQL for embeds granted view:EmbedCompiledSql', async () => {
        const { service } = buildService();
        const grantedAccount = {
            ...account,
            user: {
                id: 'viewer-1',
                ability: new Ability<PossibleAbilities>([
                    {
                        subject: 'EmbedCompiledSql',
                        action: 'view',
                        conditions: {
                            organizationUuid: 'org-uuid',
                            projectUuid: 'project-uuid',
                        },
                    },
                ]),
            },
        } as unknown as AnonymousAccount;

        const result = await service.getEmbedArtifactVizQuery(
            grantedAccount,
            ...artifactArgs,
        );

        expect(result).toEqual(expect.objectContaining({ query }));
    });
});

describe('artifact visualization identity refusals', () => {
    it('preserves the typed refusal from query execution', async () => {
        const { service, asyncQueryService } = buildService();
        const refusal = new AiAccessRefusedError(
            AiAccessRefusalReason.NEEDS_SIGN_IN,
        );
        asyncQueryService.executeAsyncMetricQuery.mockRejectedValue(refusal);
        await expect(
            service.getArtifactVizQuery(user, {
                projectUuid: 'project-uuid',
                agentUuid: 'agent-uuid',
                artifactUuid: 'artifact-uuid',
                versionUuid: 'version-uuid',
            }),
        ).rejects.toBe(refusal);
    });
});

describe('artifact visualization agent ownership', () => {
    it.each(['chart', 'dashboard'] as const)(
        'rejects a mismatched path agent before executing a %s query',
        async (artifactType) => {
            const { service, aiAgentModel, asyncQueryService } = buildService();
            aiAgentModel.findThread.mockResolvedValue({
                organizationUuid: 'org-uuid',
                projectUuid: 'project-uuid',
                agentUuid: 'different-thread-agent',
            });
            const options = {
                projectUuid: 'project-uuid',
                agentUuid: 'agent-uuid',
                artifactUuid: 'artifact-uuid',
                versionUuid: 'version-uuid',
            };
            await expect(
                artifactType === 'chart'
                    ? service.getArtifactVizQuery(user, options)
                    : service.getDashboardArtifactChartVizQuery(user, {
                          ...options,
                          chartIndex: 0,
                      }),
            ).rejects.toThrow(
                'Insufficient permissions to access this artifact',
            );
            expect(
                asyncQueryService.executeAsyncMetricQuery,
            ).not.toHaveBeenCalled();
            expect(
                asyncQueryService.executeAsyncMergeQuery,
            ).not.toHaveBeenCalled();
        },
    );
});
