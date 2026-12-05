import { Ability } from '@casl/ability';
import {
    BinType,
    ConflictError,
    CustomDimensionType,
    DbtProjectType,
    FeatureFlags,
    ForbiddenError,
    NotFoundError,
    ParameterError,
    PullRequestProvider,
    PullRequestSource,
    PullRequestState,
    SupportedDbtVersions,
    type DbtBitBucketProjectConfig,
    type PossibleAbilities,
} from '@lightdash/common';
import { analyticsMock } from '../../analytics/LightdashAnalytics.mock';
import { fromSession } from '../../auth/account';
import * as BitbucketClient from '../../clients/bitbucket/Bitbucket';
import { lightdashConfigMock } from '../../config/lightdashConfig.mock';
import { GithubAppInstallationsModel } from '../../models/GithubAppInstallations/GithubAppInstallationsModel';
import { ProjectDbtSourcesModel } from '../../models/ProjectDbtSourcesModel';
import { ProjectModel } from '../../models/ProjectModel/ProjectModel';
import { singleRouteProjectModelMethods } from '../../models/ProjectModel/ProjectModel.mock';
import { PullRequestsModel } from '../../models/PullRequestsModel';
import { SavedChartModel } from '../../models/SavedChartModel';
import { SpaceModel } from '../../models/SpaceModel';
import { warehouseClientMock } from '../../utils/QueryBuilder/MetricQueryBuilder.mock';
import { GithubAppService } from '../GithubAppService/GithubAppService';
import { user } from '../ProjectService/ProjectService.mock';
import { GitIntegrationService } from './GitIntegrationService';
import {
    CUSTOM_DIMENSION,
    CUSTOM_METRIC,
    EXPECTED_SCHEMA_YML_WITH_CUSTOM_DIMENSION,
    EXPECTED_SCHEMA_YML_WITH_CUSTOM_METRIC,
    EXPLORE,
    SCHEMA_YML,
} from './GitIntegrationService.mock';

vi.mock('@lightdash/warehouses', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@lightdash/warehouses')>()),
    warehouseSqlBuilderFromType: vi.fn(() => warehouseClientMock),
}));

vi.mock('../../clients/bitbucket/Bitbucket', async () => ({
    ...(await vi.importActual<
        typeof import('../../clients/bitbucket/Bitbucket')
    >('../../clients/bitbucket/Bitbucket')),
    getBranch: vi.fn(),
    createBranch: vi.fn(),
    getFileContent: vi.fn(),
    commitFiles: vi.fn(),
    createPullRequest: vi.fn(),
}));

const config: DbtBitBucketProjectConfig = {
    type: DbtProjectType.BITBUCKET,
    username: 'developer',
    personal_access_token: 'project-token',
    repository: 'workspace/analytics',
    branch: 'release/dbt',
    project_sub_path: '/semantic/',
};
const writebackUser = {
    ...user,
    organizationUuid: 'organization',
    ability: new Ability<PossibleAbilities>([
        {
            action: 'manage',
            subject: 'CustomFields',
            conditions: {
                organizationUuid: 'organization',
                projectUuid: 'project',
            },
        },
        {
            action: 'manage',
            subject: 'SourceCode',
            conditions: {
                organizationUuid: 'organization',
                projectUuid: 'project',
                isProtectedBranch: false,
            },
        },
        {
            action: 'view',
            subject: 'SourceCode',
            conditions: {
                organizationUuid: 'organization',
                projectUuid: 'project',
            },
        },
    ]),
};
const prUrl = 'https://bitbucket.org/workspace/analytics/pull-requests/17';
const setup = () => {
    const project = {
        organizationUuid: 'organization',
        projectUuid: 'project',
        name: 'Analytics',
        dbtVersion: SupportedDbtVersions.V1_9,
        dbtConnection: { ...config, personal_access_token: '' },
    };
    const projectModel = {
        get: vi.fn().mockResolvedValue(project),
        getSummary: vi
            .fn()
            .mockResolvedValue({ organizationUuid: 'organization' }),
        getWithSensitiveFields: vi
            .fn()
            .mockResolvedValue({ ...project, dbtConnection: config }),
        getExploreFromCache: vi
            .fn()
            .mockResolvedValue({ ymlPath: 'models/schema.yml' }),
        findExploreContainingTable: vi.fn().mockResolvedValue(EXPLORE),
        getDbtSourceIdentity: vi.fn().mockResolvedValue({
            dbtSourceUuid: 'primary',
            dbtSourceName: 'Primary',
        }),
        ...singleRouteProjectModelMethods,
        getWarehouseCredentialsForProject: vi.fn().mockResolvedValue({}),
    };
    const sources = { getSources: vi.fn().mockResolvedValue([]) };
    const pullRequests = { create: vi.fn().mockResolvedValue(undefined) };
    const featureFlagModel = {
        get: vi.fn().mockResolvedValue({
            id: FeatureFlags.IndividualDbtSourceCompile,
            enabled: false,
        }),
    };
    const service = new GitIntegrationService({
        lightdashConfig: lightdashConfigMock,
        analytics: analyticsMock,
        savedChartModel: {} as SavedChartModel,
        projectModel: projectModel as unknown as ProjectModel,
        projectDbtSourcesModel: sources as unknown as ProjectDbtSourcesModel,
        spaceModel: {} as SpaceModel,
        githubAppInstallationsModel: {} as GithubAppInstallationsModel,
        githubAppService: {} as GithubAppService,
        pullRequestsModel: pullRequests as unknown as PullRequestsModel,
        featureFlagModel,
    });
    return { service, projectModel, sources, pullRequests, featureFlagModel };
};

beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(BitbucketClient.getBranch).mockResolvedValue({
        name: config.branch,
        target: { hash: 'base-sha' },
    });
    vi.mocked(BitbucketClient.createBranch).mockResolvedValue({
        name: 'new-branch',
        target: { hash: 'base-sha' },
    });
    vi.mocked(BitbucketClient.getFileContent).mockResolvedValue({
        content: SCHEMA_YML,
        sha: 'base-sha',
    });
    vi.mocked(BitbucketClient.commitFiles).mockResolvedValue(undefined);
    vi.mocked(BitbucketClient.createPullRequest).mockResolvedValue({
        number: 17,
        title: 'Adds custom fields',
        html_url: prUrl,
        state: PullRequestState.OPEN,
        head: 'new-branch',
        base: config.branch,
    });
});

describe('Bitbucket Explorer writeback', () => {
    it.each(['customMetrics', 'customDimensions'] as const)(
        'preserves both models and advances the parent commit for %s in a shared schema',
        async (fieldType) => {
            const { service } = setup();
            let content = SCHEMA_YML;
            let sha = 'base-sha';
            let writes = 0;
            vi.mocked(BitbucketClient.getFileContent).mockImplementation(
                async () => ({ content, sha }),
            );
            vi.mocked(BitbucketClient.commitFiles).mockImplementation(
                async (commit) => {
                    expect(commit.expectedParent).toBe(sha);
                    const change = commit.changes[0];
                    if (!change || change.action !== 'upsert')
                        throw new Error('Expected a schema update');
                    content = change.content;
                    writes += 1;
                    sha = `sha-${writes}`;
                },
            );

            await service.createPullRequest(
                writebackUser,
                'project',
                "'",
                fieldType === 'customMetrics'
                    ? {
                          type: fieldType,
                          fields: [
                              CUSTOM_METRIC,
                              {
                                  ...CUSTOM_METRIC,
                                  name: 'new_metric_b',
                                  table: 'table_b',
                              },
                          ],
                      }
                    : {
                          type: fieldType,
                          fields: [
                              CUSTOM_DIMENSION,
                              {
                                  ...CUSTOM_DIMENSION,
                                  id: 'amount_size_b',
                                  table: 'table_b',
                                  sql: '${table_b.dim_a}',
                              },
                          ],
                      },
            );

            expect(writes).toBe(1);
            expect(content).toContain(
                fieldType === 'customMetrics' ? 'new_metric:' : 'amount_size:',
            );
            expect(content).toContain(
                fieldType === 'customMetrics'
                    ? 'new_metric_b:'
                    : 'amount_size_b:',
            );
        },
    );

    it.each([
        ['.', 'models/schema.yml'],
        ['/', 'models/schema.yml'],
        ['./dbt', 'dbt/models/schema.yml'],
        ['/./dbt/', 'dbt/models/schema.yml'],
        ['dbt/./project', 'dbt/project/models/schema.yml'],
    ])(
        'normalizes project path %s to %s',
        async (projectSubPath, expectedPath) => {
            const { service, projectModel } = setup();
            const project = await projectModel.get();
            projectModel.get.mockResolvedValue({
                ...project,
                dbtConnection: {
                    ...project.dbtConnection,
                    project_sub_path: projectSubPath,
                },
            });
            await service.createPullRequest(writebackUser, 'project', "'", {
                type: 'customMetrics',
                fields: [CUSTOM_METRIC],
            });
            expect(BitbucketClient.getFileContent).toHaveBeenCalledWith(
                expect.objectContaining({ fileName: expectedPath }),
            );
            expect(BitbucketClient.commitFiles).toHaveBeenCalledWith(
                expect.objectContaining({
                    changes: [
                        {
                            action: 'upsert',
                            path: expectedPath,
                            content: EXPECTED_SCHEMA_YML_WITH_CUSTOM_METRIC,
                        },
                    ],
                }),
            );
        },
    );

    it('writes a metric without losing existing YAML and records a Bitbucket PR', async () => {
        const { service, pullRequests } = setup();
        await expect(
            service.createPullRequest(writebackUser, 'project', "'", {
                type: 'customMetrics',
                fields: [CUSTOM_METRIC],
            }),
        ).resolves.toEqual({ prTitle: 'Adds custom fields', prUrl });
        expect(BitbucketClient.getBranch).toHaveBeenCalledWith(
            expect.objectContaining({
                owner: 'workspace',
                repo: 'analytics',
                branch: 'release/dbt',
                token: 'project-token',
            }),
        );
        const { branch } = vi.mocked(BitbucketClient.createBranch).mock
            .calls[0][0];
        expect(branch).not.toBe(config.branch);
        expect(BitbucketClient.createBranch).toHaveBeenCalledWith(
            expect.objectContaining({ sha: 'base-sha' }),
        );
        expect(BitbucketClient.commitFiles).toHaveBeenCalledWith(
            expect.objectContaining({
                branch,
                expectedParent: 'base-sha',
                changes: [
                    {
                        action: 'upsert',
                        path: 'semantic/models/schema.yml',
                        content: EXPECTED_SCHEMA_YML_WITH_CUSTOM_METRIC,
                    },
                ],
            }),
        );
        expect(BitbucketClient.createPullRequest).toHaveBeenCalledWith(
            expect.objectContaining({ head: branch, base: config.branch }),
        );
        expect(pullRequests.create).toHaveBeenCalledWith(
            expect.objectContaining({
                provider: PullRequestProvider.BITBUCKET,
                source: PullRequestSource.CUSTOM_METRIC,
                projectUuid: 'project',
                owner: 'workspace',
                repo: 'analytics',
                prNumber: 17,
            }),
        );
    });

    it('preserves both model changes when bulk metrics share a YAML file', async () => {
        const { service } = setup();
        let content = SCHEMA_YML;
        let sha = 'base-sha';
        vi.mocked(BitbucketClient.getFileContent).mockImplementation(
            async () => ({ content, sha }),
        );
        vi.mocked(BitbucketClient.commitFiles).mockImplementation(
            async (args) => {
                expect(args.expectedParent).toBe(sha);
                const change = args.changes[0];
                if (change.action !== 'upsert') {
                    throw new Error('Expected YAML update');
                }
                content = change.content;
                sha = 'updated-sha';
            },
        );
        await service.createPullRequest(writebackUser, 'project', "'", {
            type: 'customMetrics',
            fields: [
                CUSTOM_METRIC,
                { ...CUSTOM_METRIC, name: 'second_metric', table: 'table_b' },
            ],
        });
        expect(content).toContain('new_metric:');
        expect(content).toContain('second_metric:');
        expect(content).toContain('# comment at the top');
        expect(content).toContain('metric_a:');
        expect(BitbucketClient.createPullRequest).toHaveBeenCalledTimes(1);
    });

    it('writes supported custom SQL dimensions through the existing YAML editor', async () => {
        const { service, pullRequests } = setup();
        await service.createPullRequest(writebackUser, 'project', "'", {
            type: 'customDimensions',
            fields: [CUSTOM_DIMENSION],
        });
        expect(BitbucketClient.commitFiles).toHaveBeenCalledWith(
            expect.objectContaining({
                changes: [
                    {
                        action: 'upsert',
                        path: 'semantic/models/schema.yml',
                        content: EXPECTED_SCHEMA_YML_WITH_CUSTOM_DIMENSION,
                    },
                ],
            }),
        );
        expect(pullRequests.create).toHaveBeenCalledWith(
            expect.objectContaining({
                source: PullRequestSource.CUSTOM_DIMENSION,
            }),
        );
    });

    it('previews dimensions from the configured base without writing a branch', async () => {
        const { service } = setup();
        const result = await service.previewCustomDimensions(
            fromSession(writebackUser, 'session-cookie'),
            'project',
            [CUSTOM_DIMENSION],
            "'",
        );
        expect(result.yaml).toContain('amount_size:');
        expect(result.yaml).toContain('${table_a.dim_a}');
        expect(BitbucketClient.getFileContent).toHaveBeenCalledWith(
            expect.objectContaining({
                branch: config.branch,
                fileName: 'semantic/models/schema.yml',
            }),
        );
        expect(BitbucketClient.createBranch).not.toHaveBeenCalled();
        expect(BitbucketClient.commitFiles).not.toHaveBeenCalled();
    });

    it('requires source-code management before reading the token', async () => {
        const { service, projectModel } = setup();
        const customFieldsOnly = {
            ...writebackUser,
            ability: new Ability<PossibleAbilities>([
                {
                    action: 'manage',
                    subject: 'CustomFields',
                    conditions: {
                        organizationUuid: 'organization',
                        projectUuid: 'project',
                    },
                },
            ]),
        };
        await expect(
            service.createPullRequest(customFieldsOnly, 'project', "'", {
                type: 'customMetrics',
                fields: [CUSTOM_METRIC],
            }),
        ).rejects.toBeInstanceOf(ForbiddenError);
        expect(projectModel.getWithSensitiveFields).not.toHaveBeenCalled();
        expect(BitbucketClient.createBranch).not.toHaveBeenCalled();
    });

    it('authorizes against the actual project organization before reading secrets', async () => {
        const { service, projectModel } = setup();
        projectModel.getSummary.mockResolvedValue({
            organizationUuid: 'another-organization',
        });
        await expect(
            service.createPullRequest(writebackUser, 'project', "'", {
                type: 'customMetrics',
                fields: [CUSTOM_METRIC],
            }),
        ).rejects.toBeInstanceOf(ForbiddenError);
        expect(projectModel.getWithSensitiveFields).not.toHaveBeenCalled();
    });

    it('refuses ambiguous additional Bitbucket sources before calling Git', async () => {
        const { service, sources } = setup();
        sources.getSources.mockResolvedValue([
            {
                name: 'Additional Bitbucket',
                projectDbtSourceUuid: 'additional',
                dbtConnection: config,
            },
        ]);
        await expect(
            service.createPullRequest(writebackUser, 'project', "'", {
                type: 'customMetrics',
                fields: [CUSTOM_METRIC],
            }),
        ).rejects.toThrow(/multiple git-backed dbt sources/);
        expect(BitbucketClient.getBranch).not.toHaveBeenCalled();
        expect(BitbucketClient.getFileContent).not.toHaveBeenCalled();
    });

    it('writes to an additional Bitbucket source that owns the model when individual dbt source compile is on', async () => {
        const { service, sources, projectModel, featureFlagModel } = setup();
        featureFlagModel.get.mockResolvedValue({
            id: FeatureFlags.IndividualDbtSourceCompile,
            enabled: true,
        });
        projectModel.findExploreContainingTable.mockResolvedValue({
            ...EXPLORE,
            tables: {
                ...EXPLORE.tables,
                table_a: {
                    ...EXPLORE.tables.table_a,
                    dbtSourceUuid: 'marketing',
                    dbtSourceName: 'Marketing',
                    ymlPath: 'models/schema.yml',
                },
            },
        });
        sources.getSources.mockResolvedValue([
            {
                name: 'Marketing',
                projectDbtSourceUuid: 'marketing',
                hasCredentialError: false,
                dbtConnection: {
                    ...config,
                    personal_access_token: 'marketing-token',
                    repository: 'workspace/marketing',
                    branch: 'main',
                    project_sub_path: 'dbt',
                },
            },
        ]);

        await service.createPullRequest(writebackUser, 'project', "'", {
            type: 'customMetrics',
            fields: [CUSTOM_METRIC],
        });

        expect(projectModel.getWithSensitiveFields).not.toHaveBeenCalled();
        expect(BitbucketClient.getBranch).toHaveBeenCalledWith(
            expect.objectContaining({
                owner: 'workspace',
                repo: 'marketing',
                branch: 'main',
                token: 'marketing-token',
            }),
        );
        expect(BitbucketClient.commitFiles).toHaveBeenCalledWith(
            expect.objectContaining({
                repo: 'marketing',
                changes: [
                    {
                        action: 'upsert',
                        path: 'dbt/models/schema.yml',
                        content: EXPECTED_SCHEMA_YML_WITH_CUSTOM_METRIC,
                    },
                ],
            }),
        );
        expect(BitbucketClient.createPullRequest).toHaveBeenCalledWith(
            expect.objectContaining({ repo: 'marketing', base: 'main' }),
        );
    });

    it.each(['preview', 'create'] as const)(
        'uses native YAML to %s a custom dimension for a Bitbucket source',
        async (action) => {
            const { service, sources, projectModel, featureFlagModel } =
                setup();
            featureFlagModel.get.mockResolvedValue({
                id: FeatureFlags.IndividualDbtSourceCompile,
                enabled: true,
            });
            projectModel.findExploreContainingTable.mockResolvedValue({
                ...EXPLORE,
                tables: {
                    ...EXPLORE.tables,
                    table_a: {
                        ...EXPLORE.tables.table_a,
                        dbtSourceUuid: 'marketing',
                        dbtSourceName: 'Marketing',
                        ymlPath: 'models/orders.yaml',
                    },
                },
            });
            sources.getSources.mockResolvedValue([
                {
                    name: 'Marketing',
                    projectDbtSourceUuid: 'marketing',
                    hasCredentialError: false,
                    dbtConnection: {
                        ...config,
                        repository: 'workspace/marketing',
                        project_sub_path: 'dbt',
                        semanticLayer: 'lightdash',
                    },
                },
            ]);
            projectModel.getExploreFromCache.mockResolvedValue({
                ymlPath: 'models/orders.yaml',
            });
            vi.mocked(BitbucketClient.getFileContent).mockResolvedValue({
                content: `type: model
name: table_a
sql_from: public.table_a
dimensions:
  - name: dim_a
    type: number
    sql: dim_a
`,
                sha: 'base-sha',
            });

            if (action === 'preview') {
                const { yaml } = await service.previewCustomDimensions(
                    fromSession(writebackUser, 'session-cookie'),
                    'project',
                    [CUSTOM_DIMENSION],
                    "'",
                );
                expect(yaml).toMatch(/^dimensions:\n\s+- name: amount_size/m);
                expect(BitbucketClient.createBranch).not.toHaveBeenCalled();
                expect(
                    BitbucketClient.createPullRequest,
                ).not.toHaveBeenCalled();
            } else {
                await service.createPullRequest(writebackUser, 'project', "'", {
                    type: 'customDimensions',
                    fields: [CUSTOM_DIMENSION],
                });
                expect(BitbucketClient.commitFiles).toHaveBeenCalledWith(
                    expect.objectContaining({
                        repo: 'marketing',
                        changes: [
                            {
                                action: 'upsert',
                                path: 'dbt/models/orders.yaml',
                                content:
                                    expect.stringContaining(
                                        'name: amount_size',
                                    ),
                            },
                        ],
                    }),
                );
                expect(BitbucketClient.createPullRequest).toHaveBeenCalledWith(
                    expect.objectContaining({
                        repo: 'marketing',
                        body: expect.stringContaining('native Lightdash model'),
                    }),
                );
            }
            expect(BitbucketClient.getFileContent).toHaveBeenCalledWith(
                expect.objectContaining({
                    repo: 'marketing',
                    fileName: 'dbt/models/orders.yaml',
                }),
            );
        },
    );

    it.each([
        [undefined, 'Only metrics based on a dimension'],
        ['missing_column', 'Dimension "missing_column" not found'],
    ])(
        'requires an existing base dimension for metrics: %s',
        async (baseDimensionName, message) => {
            const { service } = setup();
            await expect(
                service.createPullRequest(writebackUser, 'project', "'", {
                    type: 'customMetrics',
                    fields: [{ ...CUSTOM_METRIC, baseDimensionName }],
                }),
            ).rejects.toThrow(message);
            expect(BitbucketClient.commitFiles).not.toHaveBeenCalled();
            expect(BitbucketClient.createPullRequest).not.toHaveBeenCalled();
        },
    );

    it('preserves fixed-number bin restrictions', async () => {
        const { service } = setup();
        await expect(
            service.createPullRequest(writebackUser, 'project', "'", {
                type: 'customDimensions',
                fields: [
                    {
                        id: 'bins',
                        name: 'Bins',
                        table: 'table_a',
                        type: CustomDimensionType.BIN,
                        dimensionId: 'table_a_dim_a',
                        binType: BinType.FIXED_NUMBER,
                        binNumber: 5,
                    },
                ],
            }),
        ).rejects.toThrow(/Fixed-number bins cannot be written back/);
        expect(BitbucketClient.createBranch).not.toHaveBeenCalled();
    });

    it.each([
        new ForbiddenError('Invalid or expired token'),
        new ForbiddenError('Insufficient token scopes'),
        new NotFoundError('Missing branch'),
    ])(
        'propagates provider failure before creating a branch: %s',
        async (error) => {
            const { service } = setup();
            vi.mocked(BitbucketClient.getBranch).mockRejectedValueOnce(error);
            await expect(
                service.createPullRequest(writebackUser, 'project', "'", {
                    type: 'customMetrics',
                    fields: [CUSTOM_METRIC],
                }),
            ).rejects.toBeInstanceOf(error.constructor);
            expect(BitbucketClient.createBranch).not.toHaveBeenCalled();
            expect(BitbucketClient.createPullRequest).not.toHaveBeenCalled();
        },
    );

    it('does not publish a PR for missing YAML', async () => {
        const { service } = setup();
        vi.mocked(BitbucketClient.getFileContent).mockRejectedValueOnce(
            new NotFoundError('Missing file'),
        );
        await expect(
            service.createPullRequest(writebackUser, 'project', "'", {
                type: 'customMetrics',
                fields: [CUSTOM_METRIC],
            }),
        ).rejects.toBeInstanceOf(NotFoundError);
        expect(BitbucketClient.commitFiles).not.toHaveBeenCalled();
        expect(BitbucketClient.createPullRequest).not.toHaveBeenCalled();
    });

    it.each([
        new ConflictError('Branch advanced'),
        new ForbiddenError('Token lacks write scope'),
    ])('does not publish a PR when committing fails: %s', async (error) => {
        const { service } = setup();
        vi.mocked(BitbucketClient.commitFiles).mockRejectedValueOnce(error);
        await expect(
            service.createPullRequest(writebackUser, 'project', "'", {
                type: 'customMetrics',
                fields: [CUSTOM_METRIC],
            }),
        ).rejects.toBeInstanceOf(error.constructor);
        expect(BitbucketClient.createPullRequest).not.toHaveBeenCalled();
    });

    it('keeps generic SQL and source-editor credential paths unsupported', async () => {
        const { service } = setup();
        await expect(
            service.getGitCredentials(writebackUser, 'project'),
        ).rejects.toBeInstanceOf(ParameterError);
        await expect(service.getProjectRepo('project')).rejects.toBeInstanceOf(
            ParameterError,
        );
        expect(BitbucketClient.createBranch).not.toHaveBeenCalled();
    });
});
