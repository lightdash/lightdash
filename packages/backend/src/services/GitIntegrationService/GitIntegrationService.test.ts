import { Ability } from '@casl/ability';
import {
    BinType,
    CustomDimensionType,
    DbtProjectType,
    ForbiddenError,
    GroupValueMatchType,
    NotFoundError,
    ParameterError,
    PossibleAbilities,
    ProjectType,
    SupportedDbtVersions,
} from '@lightdash/common';
import { analyticsMock } from '../../analytics/LightdashAnalytics.mock';
import { fromSession } from '../../auth/account';
import {
    createBranch,
    createPullRequest,
    findOpenPullRequestByHead,
    getBranches,
    getFileContent,
    getLastCommit,
    updateFile,
} from '../../clients/github/Github';
import * as GitlabClient from '../../clients/gitlab/Gitlab';
import { lightdashConfigMock } from '../../config/lightdashConfig.mock';
import { GithubAppInstallationsModel } from '../../models/GithubAppInstallations/GithubAppInstallationsModel';
import { ProjectDbtSourcesModel } from '../../models/ProjectDbtSourcesModel';
import { ProjectModel } from '../../models/ProjectModel/ProjectModel';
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
    FEATURE_FLAG_MODEL,
    GITHUB_APP_MODEL,
    PROJECT_DBT_SOURCES_MODEL,
    PROJECT_MODEL,
    SAVED_CHART_MODEL,
    SCHEMA_YML,
    SPACE_MODEL,
} from './GitIntegrationService.mock';

vi.mock('@lightdash/warehouses', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@lightdash/warehouses')>()),
    warehouseSqlBuilderFromType: vi.fn(() => warehouseClientMock),
}));

vi.mock('../../clients/github/Github.ts', () => ({
    getFileContent: vi.fn(),
    updateFile: vi.fn().mockResolvedValue(undefined),
    getLastCommit: vi.fn().mockResolvedValue({ sha: 'main-sha' }),
    createBranch: vi.fn().mockResolvedValue(undefined),
    createPullRequest: vi.fn().mockResolvedValue({
        html_url: 'https://example.com/pull/1',
        title: 'Adds custom metric',
        number: 1,
    }),
    findOpenPullRequestByHead: vi.fn().mockResolvedValue(null),
    getBranches: vi.fn().mockResolvedValue([{ name: 'main' }]),
    getOrRefreshToken: vi.fn().mockImplementation((token, refreshToken) => ({
        token,
        refreshToken,
    })),
}));

vi.mock('../../clients/gitlab/Gitlab.ts', () => ({
    createPullRequest: vi.fn(),
    getFileContent: vi.fn(),
    updateFile: vi.fn(),
}));

const updateFileResponse: Awaited<ReturnType<typeof updateFile>> = {
    status: 200,
    url: 'https://api.github.com/repos/owner/repo/contents/schema.yml',
    headers: {},
    data: { content: null, commit: {} },
};

describe('GitIntegrationService', () => {
    const service = new GitIntegrationService({
        lightdashConfig: lightdashConfigMock,
        analytics: analyticsMock,
        savedChartModel: SAVED_CHART_MODEL as unknown as SavedChartModel,
        projectModel: PROJECT_MODEL as unknown as ProjectModel,
        projectDbtSourcesModel:
            PROJECT_DBT_SOURCES_MODEL as unknown as ProjectDbtSourcesModel,
        spaceModel: SPACE_MODEL as unknown as SpaceModel,
        githubAppInstallationsModel:
            GITHUB_APP_MODEL as unknown as GithubAppInstallationsModel,
        githubAppService: {
            getValidUserToken: vi.fn().mockResolvedValue(undefined),
        } as unknown as GithubAppService,
        pullRequestsModel: {
            create: vi.fn(),
        } as unknown as PullRequestsModel,
        featureFlagModel: FEATURE_FLAG_MODEL,
    });

    beforeEach(() => {
        vi.mocked(updateFile).mockReset().mockResolvedValue(updateFileResponse);
        vi.mocked(GitlabClient.updateFile).mockReset();
        vi.mocked(getFileContent).mockResolvedValue({
            content: SCHEMA_YML,
            sha: 'sha',
        });
    });

    afterEach(() => {
        vi.clearAllMocks();
    });

    it.each(['preview', 'create'] as const)(
        'rejects native SQL Runner model %s before writing to Git',
        async (action) => {
            const project = await PROJECT_MODEL.get();
            const nativeProject = {
                ...project,
                dbtConnection: {
                    ...project.dbtConnection,
                    semanticLayer: 'lightdash',
                },
            };
            const projectUser = {
                ...user,
                organizationUuid: 'organizationUuid',
            };
            PROJECT_MODEL.get.mockResolvedValue(nativeProject);
            try {
                await expect(
                    action === 'preview'
                        ? service.writeBackPreview(
                              projectUser,
                              'projectUuid',
                              'model',
                          )
                        : service.createPullRequestFromSql(
                              projectUser,
                              'projectUuid',
                              'model',
                              'select 1',
                              [],
                          ),
                ).rejects.toThrow(
                    'SQL Runner model creation is only supported for dbt projects',
                );
                expect(createBranch).not.toHaveBeenCalled();
                expect(updateFile).not.toHaveBeenCalled();
            } finally {
                PROJECT_MODEL.get.mockResolvedValue(project);
            }
        },
    );

    describe('project source access', () => {
        const sourceCodeUser = {
            ...user,
            organizationUuid: 'organizationUuid',
            ability: new Ability<PossibleAbilities>([
                {
                    action: 'view',
                    subject: 'SourceCode',
                    conditions: { projectUuid: 'projectUuid' },
                },
                {
                    action: 'manage',
                    subject: 'SourceCode',
                    conditions: {
                        projectUuid: 'projectUuid',
                        isProtectedBranch: false,
                    },
                },
            ]),
        };

        it('reads repository content with project source access', async () => {
            await expect(
                service.getFileOrDirectory(
                    sourceCodeUser,
                    'projectUuid',
                    'main',
                    'models/schema.yml',
                ),
            ).resolves.toEqual({
                type: 'file',
                content: SCHEMA_YML,
                sha: 'sha',
                path: 'models/schema.yml',
            });
        });

        it('rejects access outside the active organization before resolving the repository', async () => {
            PROJECT_MODEL.getSummary.mockResolvedValueOnce({
                projectUuid: 'projectUuid',
                organizationUuid: 'other-organization',
            });
            await expect(
                service.getFileOrDirectory(
                    sourceCodeUser,
                    'projectUuid',
                    'main',
                    'models/schema.yml',
                ),
            ).rejects.toBeInstanceOf(ForbiddenError);
            expect(PROJECT_MODEL.get).not.toHaveBeenCalled();
            expect(getFileContent).not.toHaveBeenCalled();
        });

        it('keeps the configured branch protected for project editors', async () => {
            await expect(
                service.saveFile(
                    sourceCodeUser,
                    'projectUuid',
                    'main',
                    'models/schema.yml',
                    SCHEMA_YML,
                ),
            ).rejects.toThrow('Cannot write to protected branch "main"');
            expect(updateFile).not.toHaveBeenCalled();
        });

        it('lists branches for a user who can create a preview of the project', async () => {
            const previewUser = {
                ...sourceCodeUser,
                ability: new Ability<PossibleAbilities>([
                    {
                        action: 'create',
                        subject: 'Project',
                        conditions: {
                            type: ProjectType.PREVIEW,
                            upstreamProjectUuid: 'projectUuid',
                        },
                    },
                ]),
            };
            await expect(
                service.getBranches(previewUser, 'projectUuid'),
            ).resolves.toEqual(['main']);
            expect(getBranches).toHaveBeenCalledTimes(1);
        });

        describe('a project whose models are only in its sources', () => {
            const modelSourcesMessage =
                "This project has no git repository of its own. Its models are in its model sources, and this feature can use only a project's own repository for now.";

            const withNoneProject = async (
                individualDbtSourceCompile: boolean,
                hasSources: boolean,
            ) => {
                const project = await PROJECT_MODEL.get();
                PROJECT_MODEL.get.mockResolvedValue({
                    ...project,
                    dbtConnection: { type: DbtProjectType.NONE },
                } as unknown as typeof project);
                FEATURE_FLAG_MODEL.get.mockResolvedValue({
                    id: 'individual-dbt-source-compile',
                    enabled: individualDbtSourceCompile,
                });
                const restoreSources = Object.assign(
                    PROJECT_DBT_SOURCES_MODEL,
                    {
                        hasServerCompiledSources: vi
                            .fn()
                            .mockResolvedValue(hasSources),
                    },
                );
                return () => {
                    PROJECT_MODEL.get.mockResolvedValue(project);
                    FEATURE_FLAG_MODEL.get.mockResolvedValue({
                        id: 'individual-dbt-source-compile',
                        enabled: false,
                    });
                    Reflect.deleteProperty(
                        restoreSources,
                        'hasServerCompiledSources',
                    );
                };
            };

            it.each([
                [
                    'git-integration branches',
                    () => service.getBranches(sourceCodeUser, 'projectUuid'),
                ],
                [
                    'git branches',
                    () =>
                        service.listBranchesForProject(
                            sourceCodeUser,
                            'projectUuid',
                        ),
                ],
            ])(
                'explains in plain words why %s cannot open the sources',
                async (_label, call) => {
                    const restore = await withNoneProject(true, true);
                    try {
                        await expect(call()).rejects.toThrow(
                            expect.objectContaining({
                                name: 'ParameterError',
                                message: modelSourcesMessage,
                            }),
                        );
                    } finally {
                        restore();
                    }
                },
            );

            it.each([
                ['the flag is off', false, true],
                ['the project has no sources', true, false],
            ])(
                'keeps the old error when %s',
                async (_label, individualDbtSourceCompile, hasSources) => {
                    const restore = await withNoneProject(
                        individualDbtSourceCompile,
                        hasSources,
                    );
                    try {
                        await expect(
                            service.getBranches(sourceCodeUser, 'projectUuid'),
                        ).rejects.toThrow(
                            'invalid dbt connection type none for project',
                        );
                    } finally {
                        restore();
                    }
                },
            );
        });
    });

    describe('updateFile', () => {
        it.each([
            { provider: DbtProjectType.GITHUB, fieldType: 'customMetrics' },
            { provider: DbtProjectType.GITHUB, fieldType: 'customDimensions' },
            { provider: DbtProjectType.GITLAB, fieldType: 'customMetrics' },
            { provider: DbtProjectType.GITLAB, fieldType: 'customDimensions' },
        ] as const)(
            'preserves both models in a shared dbt schema for $provider $fieldType',
            async ({ provider, fieldType }) => {
                let content = SCHEMA_YML;
                let sha = 'sha-0';
                let writes = 0;
                const read =
                    provider === DbtProjectType.GITHUB
                        ? getFileContent
                        : GitlabClient.getFileContent;
                const write =
                    provider === DbtProjectType.GITHUB
                        ? updateFile
                        : GitlabClient.updateFile;
                vi.mocked(read).mockImplementation(async () => ({
                    content,
                    sha,
                }));
                vi.mocked(write).mockImplementation(async (update) => {
                    if (update.fileSha !== sha)
                        throw new Error('File changed since it was read');
                    content = update.content;
                    writes += 1;
                    sha = `sha-${writes}`;
                    return updateFileResponse;
                });

                await service.updateFile({
                    owner: 'owner',
                    repo: 'repo',
                    path: 'path',
                    projectUuid: 'projectUuid',
                    branch: 'branch',
                    token: 'token',
                    quoteChar: "'",
                    mainBranch: 'main',
                    type: provider,
                    ...(fieldType === 'customMetrics'
                        ? {
                              fieldType,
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
                              fieldType,
                              fields: [
                                  CUSTOM_DIMENSION,
                                  {
                                      ...CUSTOM_DIMENSION,
                                      id: 'amount_size_b',
                                      table: 'table_b',
                                      sql: '${table_b.dim_a}',
                                  },
                              ],
                          }),
                });

                expect(writes).toBe(1);
                expect(content).toContain(
                    fieldType === 'customMetrics'
                        ? 'new_metric:'
                        : 'amount_size:',
                );
                expect(content).toContain(
                    fieldType === 'customMetrics'
                        ? 'new_metric_b:'
                        : 'amount_size_b:',
                );
            },
        );

        it('should update the file for custom metrics', async () => {
            await service.updateFile({
                owner: 'owner',
                repo: 'repo',
                path: 'path',
                projectUuid: 'projectUuid',
                fieldType: 'customMetrics',
                fields: [CUSTOM_METRIC],
                branch: 'branch',
                token: 'token',
                quoteChar: `'`,
                mainBranch: 'main',
                type: DbtProjectType.GITHUB,
            });
            expect(updateFile).toHaveBeenCalledTimes(1);
            expect(updateFile).toHaveBeenCalledWith(
                expect.objectContaining({
                    content: EXPECTED_SCHEMA_YML_WITH_CUSTOM_METRIC,
                }),
            );
        });
        it('should update the file for custom dimensions', async () => {
            await service.updateFile({
                owner: 'owner',
                repo: 'repo',
                path: 'path',
                projectUuid: 'projectUuid',
                fieldType: 'customDimensions',
                fields: [CUSTOM_DIMENSION],
                branch: 'branch',
                token: 'token',
                quoteChar: `'`,
                mainBranch: 'main',
                type: DbtProjectType.GITHUB,
            });
            expect(updateFile).toHaveBeenCalledTimes(1);
            // @ts-expect-error
            expect(updateFile.mock.calls[0][0].content).toEqual(
                EXPECTED_SCHEMA_YML_WITH_CUSTOM_DIMENSION,
            );
        });
    });

    describe('native metric pull requests', () => {
        const source = `# original native file
type: model
name: table_a
sql_from: public.table_a
dimensions:
  - name: dim_a
    type: number
    sql: dim_a
`;
        it.each([false, true])(
            'prepares native YAML against the configured branch, invalid metric: %s',
            async (invalid) => {
                const project = await PROJECT_MODEL.get();
                const explores = await PROJECT_MODEL.getAllExploresFromCache();
                const nativeProject = {
                    ...project,
                    dbtConnection: {
                        ...project.dbtConnection,
                        branch: 'release',
                        semanticLayer: 'lightdash',
                    },
                };
                PROJECT_MODEL.get.mockResolvedValue(nativeProject);
                const nativeExplores = {
                    another_explore: {
                        tables: {
                            table_a: {
                                ymlPath: 'models/nested/original.yaml',
                            },
                            table_b: { ymlPath: 'models/table_b.yml' },
                        },
                    },
                };
                PROJECT_MODEL.getAllExploresFromCache.mockResolvedValue(
                    nativeExplores,
                );
                vi.mocked(getFileContent).mockImplementation(async (file) => ({
                    content: file.fileName.endsWith('table_b.yml')
                        ? source.replace('name: table_a', 'name: table_b')
                        : source,
                    sha: 'original-sha',
                }));
                try {
                    const request = service.createPullRequest(
                        { ...user, organizationUuid: 'organizationUuid' },
                        'projectUuid',
                        "'",
                        {
                            type: 'customMetrics',
                            fields: [
                                CUSTOM_METRIC,
                                ...(invalid
                                    ? [
                                          {
                                              ...CUSTOM_METRIC,
                                              name: 'unsupported',
                                              table: 'table_b',
                                              baseDimensionName: undefined,
                                          },
                                      ]
                                    : []),
                            ],
                        },
                    );
                    if (invalid) {
                        await expect(request).rejects.toThrow(
                            'Only metrics based on a dimension are supported',
                        );
                        expect(createBranch).not.toHaveBeenCalled();
                        expect(updateFile).not.toHaveBeenCalled();
                        expect(createPullRequest).not.toHaveBeenCalled();
                    } else {
                        await expect(request).resolves.toMatchObject({
                            prUrl: 'https://example.com/pull/1',
                        });
                        expect(getFileContent).toHaveBeenCalledWith(
                            expect.objectContaining({
                                branch: 'release',
                                fileName: 'path/models/nested/original.yaml',
                            }),
                        );
                        expect(updateFile).toHaveBeenCalledWith(
                            expect.objectContaining({
                                fileName: 'path/models/nested/original.yaml',
                                fileSha: 'original-sha',
                                content: expect.stringContaining('new_metric:'),
                                branch: expect.stringMatching(/^lightdash-/),
                            }),
                        );
                        expect(createPullRequest).toHaveBeenCalledWith(
                            expect.objectContaining({ base: 'release' }),
                        );
                    }
                } finally {
                    PROJECT_MODEL.get.mockResolvedValue(project);
                    PROJECT_MODEL.getAllExploresFromCache.mockResolvedValue(
                        explores,
                    );
                }
            },
        );
    });

    it('previews and writes native SQL dimensions and bins into the original model', async () => {
        const project = await PROJECT_MODEL.get();
        const nativeProject = {
            ...project,
            dbtConnection: {
                ...project.dbtConnection,
                semanticLayer: 'lightdash',
            },
        };
        PROJECT_MODEL.get.mockResolvedValue(nativeProject);
        vi.mocked(getFileContent).mockResolvedValue({
            content: `type: model
name: table_a
sql_from: public.table_a
dimensions:
  - name: dim_a
    type: number
    sql: \${TABLE}.dim_a * 2
`,
            sha: 'native-sha',
        });
        const dimensions = [
            CUSTOM_DIMENSION,
            {
                id: 'amount_band',
                name: 'Amount band',
                table: 'table_a',
                type: CustomDimensionType.BIN as const,
                dimensionId: 'table_a_dim_a',
                binType: BinType.FIXED_WIDTH as const,
                binWidth: 10,
            },
        ];
        try {
            const preview = await service.previewCustomDimensions(
                fromSession(
                    { ...user, organizationUuid: 'organizationUuid' },
                    'session-cookie',
                ),
                'projectUuid',
                dimensions,
                "'",
            );
            expect(preview.yaml).toContain('dimensions:');
            expect(preview.yaml).toContain('name: amount_band');
            expect(preview.yaml).toContain('${TABLE}.dim_a * 2');
            expect(preview.yaml).not.toContain('additional_dimensions');
            await service.createPullRequest(
                { ...user, organizationUuid: 'organizationUuid' },
                'projectUuid',
                "'",
                { type: 'customDimensions', fields: dimensions },
            );
            expect(updateFile).toHaveBeenCalledWith(
                expect.objectContaining({
                    fileName: 'path/models/nested/original.yaml',
                    content: expect.stringContaining('name: amount_band'),
                }),
            );
        } finally {
            PROJECT_MODEL.get.mockResolvedValue(project);
        }
    });

    describe('findOpenPullRequestForBranch', () => {
        it('returns the open PR the provider has for the branch', async () => {
            vi.mocked(findOpenPullRequestByHead).mockResolvedValueOnce({
                number: 12,
                url: 'https://example.com/pull/12',
            });

            await expect(
                service.findOpenPullRequestForBranch(
                    { ...user, organizationUuid: 'organizationUuid' },
                    'projectUuid',
                    'lightdash/write-back/host/slug',
                ),
            ).resolves.toEqual({
                prNumber: 12,
                prUrl: 'https://example.com/pull/12',
            });
            expect(findOpenPullRequestByHead).toHaveBeenCalledWith(
                expect.objectContaining({
                    head: 'lightdash/write-back/host/slug',
                }),
            );
        });

        it('returns null when the branch has no open PR', async () => {
            await expect(
                service.findOpenPullRequestForBranch(
                    { ...user, organizationUuid: 'organizationUuid' },
                    'projectUuid',
                    'lightdash/write-back/host/slug',
                ),
            ).resolves.toBeNull();
        });
    });

    describe('previewCustomDimensions', () => {
        it('rejects invalid YAML quote characters before reading project files', async () => {
            await expect(
                service.previewCustomDimensions(
                    fromSession(
                        { ...user, organizationUuid: 'organizationUuid' },
                        'session-cookie',
                    ),
                    'projectUuid',
                    [CUSTOM_DIMENSION],
                    ';',
                ),
            ).rejects.toThrow(
                'YAML quote character must be either a single or double quote',
            );
            expect(getFileContent).not.toHaveBeenCalled();
        });

        it('uses the compiled dimension SQL and project warehouse dialect without placeholders', async () => {
            vi.mocked(getFileContent).mockResolvedValueOnce({
                content: `version: 2
models:
  - name: table_a
    columns:
      - name: dim_a
        meta:
          dimension:
            sql: \${TABLE}.dim_a * 2`,
                sha: 'sha',
            });
            PROJECT_MODEL.findExploreContainingTable.mockResolvedValueOnce({
                ...EXPLORE,
                tables: {
                    ...EXPLORE.tables,
                    table_a: {
                        ...EXPLORE.tables.table_a,
                        dimensions: {
                            ...EXPLORE.tables.table_a.dimensions,
                            dim_a: {
                                ...EXPLORE.tables.table_a.dimensions.dim_a,
                                sql: '${TABLE}.dim_a * 2',
                            },
                        },
                    },
                },
            });

            const result = await service.previewCustomDimensions(
                fromSession(
                    { ...user, organizationUuid: 'organizationUuid' },
                    'session-cookie',
                ),
                'projectUuid',
                [
                    {
                        id: 'amount_range',
                        name: 'Amount range',
                        table: 'table_a',
                        type: CustomDimensionType.BIN,
                        dimensionId: 'table_a_dim_a',
                        binType: BinType.FIXED_WIDTH,
                        binWidth: 10,
                    },
                    {
                        id: 'custom_range',
                        name: 'Custom range',
                        table: 'table_a',
                        type: CustomDimensionType.BIN,
                        dimensionId: 'table_a_dim_a',
                        binType: BinType.CUSTOM_RANGE,
                        customRange: [
                            { from: undefined, to: 10 },
                            { from: 10, to: undefined },
                        ],
                    },
                    {
                        id: 'custom_group',
                        name: 'Custom group',
                        table: 'table_a',
                        type: CustomDimensionType.BIN,
                        dimensionId: 'table_a_dim_a',
                        binType: BinType.CUSTOM_GROUP,
                        customGroups: [
                            {
                                name: 'High',
                                values: [
                                    {
                                        matchType: GroupValueMatchType.EXACT,
                                        value: '20',
                                    },
                                ],
                            },
                        ],
                    },
                ],
                '"',
            );

            expect(result.yaml).toContain('${TABLE}.dim_a * 2');
            expect(result.yaml).toContain("|| ' - ' ||");
            expect(result.yaml).toContain('custom_range:');
            expect(result.yaml).toContain('custom_group:');
            expect(result.yaml).not.toContain('${reference_column}');
            expect(getFileContent).toHaveBeenCalledWith(
                expect.objectContaining({ branch: 'main' }),
            );
        });
    });

    describe('createPullRequest', () => {
        const writebackUser = {
            ...user,
            organizationUuid: 'organizationUuid',
        };

        const additionalSource = {
            projectDbtSourceUuid: 'additional-source-uuid',
            name: 'Additional source',
            dbtConnection: {
                type: DbtProjectType.GITHUB,
            },
        };

        it('refuses fixed-number bins before creating a branch', async () => {
            await expect(
                service.createPullRequest(writebackUser, 'projectUuid', "'", {
                    type: 'customDimensions',
                    fields: [
                        {
                            id: 'amount_range',
                            name: 'Amount range',
                            table: 'table_a',
                            type: CustomDimensionType.BIN,
                            dimensionId: 'table_a_dim_a',
                            binType: BinType.FIXED_NUMBER,
                            binNumber: 5,
                        },
                    ],
                }),
            ).rejects.toThrow(
                'Fixed-number bins cannot be written back because their boundaries depend on query results',
            );

            expect(createBranch).not.toHaveBeenCalled();
        });

        it('keeps saved-chart bin replacement disabled to preserve ordering', async () => {
            await service.createPullRequest(writebackUser, 'projectUuid', "'", {
                type: 'customDimensions',
                fields: [
                    {
                        id: 'amount_range',
                        name: 'Amount range',
                        table: 'table_a',
                        type: CustomDimensionType.BIN,
                        dimensionId: 'table_a_dim_a',
                        binType: BinType.FIXED_WIDTH,
                        binWidth: 10,
                    },
                ],
            });

            expect(createPullRequest).toHaveBeenCalledWith(
                expect.objectContaining({
                    body: expect.stringContaining(
                        'Existing saved charts keep their custom bin dimensions',
                    ),
                }),
            );
        });

        it('refuses write-back for an explore from an additional source without calling Git', async () => {
            PROJECT_DBT_SOURCES_MODEL.getSources.mockResolvedValueOnce([
                additionalSource,
            ]);

            await expect(
                service.createPullRequest(writebackUser, 'projectUuid', "'", {
                    type: 'customMetrics',
                    fields: [CUSTOM_METRIC],
                }),
            ).rejects.toThrow(
                'Explore write-back cannot determine which dbt source owns this model on a project with multiple git-backed dbt sources: "Project dbt connection", "Additional source"',
            );

            expect(createBranch).not.toHaveBeenCalled();
            expect(getFileContent).not.toHaveBeenCalled();
            expect(updateFile).not.toHaveBeenCalled();
            expect(createPullRequest).not.toHaveBeenCalled();
        });

        it('keeps single-source Explore write-back unchanged', async () => {
            const result = await service.createPullRequest(
                writebackUser,
                'projectUuid',
                "'",
                {
                    type: 'customMetrics',
                    fields: [CUSTOM_METRIC],
                },
            );

            expect(PROJECT_DBT_SOURCES_MODEL.getSources).toHaveBeenCalledWith(
                'projectUuid',
            );
            expect(createBranch).toHaveBeenCalledTimes(1);
            expect(getFileContent).toHaveBeenCalledTimes(1);
            expect(updateFile).toHaveBeenCalledTimes(1);
            expect(createPullRequest).toHaveBeenCalledTimes(1);
            expect(result).toEqual({
                prTitle: 'Adds custom metric',
                prUrl: 'https://example.com/pull/1',
            });
        });

        it('keeps the existing non-git primary connection error', async () => {
            PROJECT_MODEL.get.mockResolvedValueOnce({
                projectUuid: 'projectUuid',
                organizationUuid: writebackUser.organizationUuid,
                name: 'Project',
                dbtVersion: SupportedDbtVersions.V1_9,
                dbtConnection: {
                    type: DbtProjectType.DBT,
                    repository: '',
                    branch: '',
                    project_sub_path: '',
                },
            });

            await expect(
                service.createPullRequest(writebackUser, 'projectUuid', "'", {
                    type: 'customMetrics',
                    fields: [CUSTOM_METRIC],
                }),
            ).rejects.toThrow(
                'invalid dbt connection type dbt for project Project',
            );

            expect(PROJECT_DBT_SOURCES_MODEL.getSources).toHaveBeenCalledWith(
                'projectUuid',
            );
            expect(createBranch).not.toHaveBeenCalled();
            expect(getFileContent).not.toHaveBeenCalled();
            expect(updateFile).not.toHaveBeenCalled();
            expect(createPullRequest).not.toHaveBeenCalled();
        });

        it('refuses write-back for a primary-source explore on a multi-source project', async () => {
            PROJECT_DBT_SOURCES_MODEL.getSources.mockResolvedValueOnce([
                additionalSource,
            ]);

            await expect(
                service.createPullRequest(writebackUser, 'projectUuid', "'", {
                    type: 'customMetrics',
                    fields: [{ ...CUSTOM_METRIC, table: 'primary_table' }],
                }),
            ).rejects.toThrow(
                'Explore write-back cannot determine which dbt source owns this model on a project with multiple git-backed dbt sources: "Project dbt connection", "Additional source"',
            );

            expect(createBranch).not.toHaveBeenCalled();
            expect(getFileContent).not.toHaveBeenCalled();
            expect(updateFile).not.toHaveBeenCalled();
            expect(createPullRequest).not.toHaveBeenCalled();
        });

        it('explains a missing project branch instead of a generic server error', async () => {
            vi.mocked(getLastCommit).mockRejectedValueOnce(
                new NotFoundError('Branch "main" not found in owner/repo'),
            );

            const promise = service.createPullRequest(
                writebackUser,
                'projectUuid',
                "'",
                { type: 'customMetrics', fields: [CUSTOM_METRIC] },
            );

            await expect(promise).rejects.toBeInstanceOf(NotFoundError);
            await expect(promise).rejects.toThrow(
                'Branch "main" not found in owner/repo',
            );
            await expect(promise).rejects.toThrow(
                "Check the branch configured in the project's dbt connection settings.",
            );

            expect(createBranch).not.toHaveBeenCalled();
            expect(getFileContent).not.toHaveBeenCalled();
            expect(updateFile).not.toHaveBeenCalled();
            expect(createPullRequest).not.toHaveBeenCalled();
        });
    });

    describe('Explore write-back source with individual dbt source compile', () => {
        const writebackUser = {
            ...user,
            organizationUuid: 'organizationUuid',
        };

        const marketingSource = {
            projectDbtSourceUuid: 'marketing-source-uuid',
            projectUuid: 'projectUuid',
            name: 'Marketing',
            isPrimary: false,
            precedence: 1,
            dbtConnection: {
                type: DbtProjectType.GITHUB,
                authorization_method: 'installation_id',
                installation_id: 'stale-installation-id',
                repository: 'acme/marketing',
                branch: 'develop',
                project_sub_path: 'dbt/marketing',
            },
            warehouseLocation: { database: null, schema: null },
            hasCredentialError: false,
        };

        const financeSource = {
            ...marketingSource,
            projectDbtSourceUuid: 'finance-source-uuid',
            name: 'Finance',
            dbtConnection: {
                ...marketingSource.dbtConnection,
                repository: 'acme/finance',
            },
        };

        const owned = (
            tableName: 'table_a' | 'table_b',
            sourceUuid: string,
            sourceName: string,
        ) => ({
            ...EXPLORE.tables[tableName],
            dbtSourceUuid: sourceUuid,
            dbtSourceName: sourceName,
            ymlPath: 'path/to/schema.yml',
        });

        const exploreOwnedBy = (
            tableA: { uuid: string; name: string },
            tableB: { uuid: string; name: string } = {
                uuid: 'primary-source-uuid',
                name: 'Primary',
            },
        ) => ({
            ...EXPLORE,
            dbtModelIdentity: {
                sourceUuid: tableA.uuid,
                sourceName: tableA.name,
                packageName: 'package',
                uniqueId: 'model.package.table_a',
                modelName: 'table_a',
            },
            tables: {
                table_a: owned('table_a', tableA.uuid, tableA.name),
                table_b: owned('table_b', tableB.uuid, tableB.name),
            },
        });

        const marketing = { uuid: 'marketing-source-uuid', name: 'Marketing' };
        const primary = { uuid: 'primary-source-uuid', name: 'Primary' };
        const qualifiedTable = 'marketing__table_a';
        const qualifiedPath = 'models/marketing.yml';
        const qualifiedExplore = {
            ...exploreOwnedBy(marketing),
            name: qualifiedTable,
            baseTable: qualifiedTable,
            ymlPath: qualifiedPath,
            tables: {
                [qualifiedTable]: {
                    ...owned('table_a', marketing.uuid, marketing.name),
                    name: qualifiedTable,
                    originalName: 'table_a',
                    ymlPath: qualifiedPath,
                    dimensions: Object.fromEntries(
                        Object.entries(EXPLORE.tables.table_a.dimensions).map(
                            ([name, dimension]) => [
                                name,
                                { ...dimension, table: qualifiedTable },
                            ],
                        ),
                    ),
                },
            },
        };
        const qualifiedDimension = {
            ...CUSTOM_DIMENSION,
            table: qualifiedTable,
            sql: '${marketing__table_a.dim_a}',
        };
        const previewDimensions = (
            fields: Parameters<
                GitIntegrationService['previewCustomDimensions']
            >[2],
            exploreName?: string,
        ) =>
            service.previewCustomDimensions(
                fromSession(writebackUser, 'session-cookie'),
                'projectUuid',
                fields,
                "'",
                exploreName,
            );
        const writeDimensions = (
            fields: Parameters<typeof previewDimensions>[0],
            exploreName?: string,
        ) =>
            service.createPullRequest(writebackUser, 'projectUuid', "'", {
                type: 'customDimensions',
                fields,
                exploreName,
            });

        const writeBackMetric = (table: 'table_a' | 'table_b' = 'table_a') =>
            service.createPullRequest(writebackUser, 'projectUuid', "'", {
                type: 'customMetrics',
                fields: [{ ...CUSTOM_METRIC, table }],
            });

        const expectNoGitWrites = () => {
            expect(createBranch).not.toHaveBeenCalled();
            expect(updateFile).not.toHaveBeenCalled();
            expect(createPullRequest).not.toHaveBeenCalled();
        };

        const expectNoGitCalls = () => {
            expectNoGitWrites();
            expect(getLastCommit).not.toHaveBeenCalled();
            expect(getFileContent).not.toHaveBeenCalled();
        };

        const setFlag = (enabled: boolean) =>
            FEATURE_FLAG_MODEL.get.mockResolvedValue({
                id: 'individual-dbt-source-compile',
                enabled,
            });

        beforeEach(() => {
            setFlag(true);
            PROJECT_DBT_SOURCES_MODEL.getSources.mockResolvedValue([
                marketingSource,
                financeSource,
            ]);
        });

        afterEach(() => {
            setFlag(false);
            PROJECT_DBT_SOURCES_MODEL.getSources.mockResolvedValue([]);
            PROJECT_MODEL.findExploreContainingTable.mockResolvedValue(EXPLORE);
        });

        const joinedExplore = (destinationSource = marketing) => {
            const explore = exploreOwnedBy(primary, destinationSource);
            return {
                ...explore,
                ymlPath: 'path/to/schema.yml',
                joinedTables: [
                    { table: 'table_b', sqlOn: 'true', compiledSqlOn: 'true' },
                ],
                tables: {
                    ...explore.tables,
                    table_a: {
                        ...explore.tables.table_a,
                        dbtModelUniqueId: 'model.primary.table_a',
                    },
                },
            };
        };

        const joinedField = {
            ...CUSTOM_DIMENSION,
            table: 'table_b',
            sql: '${table_a.dim_a}',
        };

        it.each(['preview', 'write-back'] as const)(
            'refuses %s when a plain-name field from another source is outside the destination model',
            async (action) => {
                const currentExplore = joinedExplore();
                const destination = {
                    ...currentExplore,
                    name: 'table_b',
                    baseTable: 'table_b',
                    joinedTables: [],
                    tables: { table_b: currentExplore.tables.table_b },
                };
                PROJECT_MODEL.findExploreContainingTable.mockResolvedValue(
                    destination,
                );
                await PROJECT_MODEL.getExploreFromCache.withImplementation(
                    (...args: string[]) =>
                        args[1] === currentExplore.name
                            ? currentExplore
                            : destination,
                    async () => {
                        const request =
                            action === 'preview'
                                ? previewDimensions([joinedField], 'table_a')
                                : writeDimensions([joinedField], 'table_a');
                        await expect(request).rejects.toThrow(
                            'Custom dimension "amount size" cannot be written back. Field "table_a.dim_a" is not available in model "table_b" or its joins.',
                        );
                    },
                );
                expectNoGitCalls();
            },
        );

        it('uses the alias declared by the destination model for a reachable field from another source', async () => {
            const currentExplore = joinedExplore();
            const destination = {
                ...currentExplore,
                name: 'table_b',
                baseTable: 'table_b',
                joinedTables: [
                    { table: 'payer', sqlOn: 'true', compiledSqlOn: 'true' },
                ],
                tables: {
                    table_b: currentExplore.tables.table_b,
                    payer: { ...currentExplore.tables.table_a, name: 'payer' },
                },
            };
            PROJECT_MODEL.findExploreContainingTable.mockResolvedValue(
                destination,
            );
            await PROJECT_MODEL.getExploreFromCache.withImplementation(
                (...args: string[]) =>
                    args[1] === currentExplore.name
                        ? currentExplore
                        : destination,
                async () => {
                    await expect(
                        previewDimensions([joinedField], 'table_a'),
                    ).resolves.toEqual({
                        yaml: expect.stringContaining('${payer.dim_a}'),
                    });
                    await writeDimensions([joinedField], 'table_a');
                },
            );
            expect(updateFile).toHaveBeenCalledWith(
                expect.objectContaining({
                    repo: 'marketing',
                    content: expect.stringContaining('${payer.dim_a}'),
                }),
            );
        });

        it.each([
            { flagEnabled: false, exploreName: 'table_a', singleSource: false },
            { flagEnabled: true, exploreName: undefined, singleSource: false },
            { flagEnabled: true, exploreName: 'table_a', singleSource: true },
        ])(
            'keeps the old lookup with flag $flagEnabled, explore $exploreName, single source $singleSource',
            async ({ flagEnabled, exploreName, singleSource }) => {
                setFlag(flagEnabled);
                if (!flagEnabled) {
                    PROJECT_DBT_SOURCES_MODEL.getSources.mockResolvedValue([]);
                }
                const currentExplore = joinedExplore(
                    singleSource ? primary : marketing,
                );
                PROJECT_MODEL.findExploreContainingTable.mockResolvedValue({
                    ...currentExplore,
                    name: 'table_b',
                    baseTable: 'table_b',
                    joinedTables: [],
                    tables: { table_b: currentExplore.tables.table_b },
                });

                await PROJECT_MODEL.getExploreFromCache.withImplementation(
                    () =>
                        singleSource
                            ? currentExplore
                            : { ymlPath: 'path/to/schema.yml' },
                    async () => {
                        await expect(
                            previewDimensions([joinedField], exploreName),
                        ).resolves.toEqual({
                            yaml: expect.stringContaining('${table_a.dim_a}'),
                        });
                        await writeDimensions([joinedField], exploreName);
                    },
                );
                expect(
                    PROJECT_MODEL.findExploreContainingTable,
                ).toHaveBeenCalledWith('projectUuid', 'table_b');
                if (!singleSource) {
                    expect(
                        PROJECT_MODEL.getExploreFromCache,
                    ).not.toHaveBeenCalledWith('projectUuid', 'table_a');
                }
            },
        );

        it('writes a model of an additional source to that source repository, branch and sub path', async () => {
            PROJECT_MODEL.findExploreContainingTable.mockResolvedValue(
                exploreOwnedBy(marketing),
            );

            await expect(writeBackMetric()).resolves.toEqual({
                prTitle: 'Adds custom metric',
                prUrl: 'https://example.com/pull/1',
            });

            expect(FEATURE_FLAG_MODEL.get).toHaveBeenCalledWith({
                featureFlagId: 'individual-dbt-source-compile',
                user: {
                    userUuid: writebackUser.userUuid,
                    organizationUuid: 'organizationUuid',
                },
            });
            expect(PROJECT_DBT_SOURCES_MODEL.getSources).toHaveBeenCalledWith(
                'projectUuid',
            );
            expect(getLastCommit).toHaveBeenCalledWith(
                expect.objectContaining({
                    owner: 'acme',
                    repo: 'marketing',
                    branch: 'develop',
                    installationId: 'installation-id',
                }),
            );
            expect(createBranch).toHaveBeenCalledWith(
                expect.objectContaining({ owner: 'acme', repo: 'marketing' }),
            );
            expect(getFileContent).toHaveBeenCalledWith(
                expect.objectContaining({
                    owner: 'acme',
                    repo: 'marketing',
                    branch: 'develop',
                    fileName: 'dbt/marketing/path/to/schema.yml',
                }),
            );
            expect(updateFile).toHaveBeenCalledWith(
                expect.objectContaining({
                    owner: 'acme',
                    repo: 'marketing',
                    fileName: 'dbt/marketing/path/to/schema.yml',
                    content: EXPECTED_SCHEMA_YML_WITH_CUSTOM_METRIC,
                }),
            );
            expect(createPullRequest).toHaveBeenCalledWith(
                expect.objectContaining({
                    owner: 'acme',
                    repo: 'marketing',
                    base: 'develop',
                    installationId: 'installation-id',
                }),
            );
        });

        it('previews custom dimensions from the repository of the owning source', async () => {
            PROJECT_MODEL.findExploreContainingTable.mockResolvedValue(
                exploreOwnedBy(marketing),
            );

            await service.previewCustomDimensions(
                fromSession(writebackUser, 'session-cookie'),
                'projectUuid',
                [CUSTOM_DIMENSION],
                "'",
            );

            expect(getFileContent).toHaveBeenCalledWith(
                expect.objectContaining({
                    owner: 'acme',
                    repo: 'marketing',
                    branch: 'develop',
                    fileName: 'dbt/marketing/path/to/schema.yml',
                }),
            );
            expectNoGitWrites();
        });

        it.each([true, false])(
            'keeps plain model SQL byte for byte with the flag enabled: %s',
            async (enabled) => {
                setFlag(enabled);
                if (enabled) {
                    PROJECT_MODEL.findExploreContainingTable.mockResolvedValue(
                        exploreOwnedBy(marketing),
                    );
                } else {
                    PROJECT_DBT_SOURCES_MODEL.getSources.mockResolvedValue([]);
                }

                await expect(
                    previewDimensions([CUSTOM_DIMENSION]),
                ).resolves.toEqual({
                    yaml: 'amount_size:\n  label: Amount size\n  type: string\n  sql: ${table_a.dim_a}\n',
                });
                await writeDimensions([CUSTOM_DIMENSION]);
                expect(updateFile).toHaveBeenCalledWith(
                    expect.objectContaining({
                        content: EXPECTED_SCHEMA_YML_WITH_CUSTOM_DIMENSION,
                    }),
                );
            },
        );

        it('uses a source-local reference in the preview and written YAML for a qualified field', async () => {
            PROJECT_MODEL.findExploreContainingTable.mockResolvedValue(
                qualifiedExplore,
            );

            await expect(
                previewDimensions([qualifiedDimension]),
            ).resolves.toEqual({
                yaml: 'amount_size:\n  label: Amount size\n  type: string\n  sql: ${dim_a}\n',
            });
            await writeDimensions([qualifiedDimension]);
            expect(updateFile).toHaveBeenCalledWith(
                expect.objectContaining({
                    content: EXPECTED_SCHEMA_YML_WITH_CUSTOM_DIMENSION.replace(
                        '${table_a.dim_a}',
                        '${dim_a}',
                    ),
                }),
            );
        });

        it('keeps the existing YAML when the flag is off and a qualified explore is still cached', async () => {
            setFlag(false);
            PROJECT_DBT_SOURCES_MODEL.getSources.mockResolvedValue([]);
            PROJECT_MODEL.findExploreContainingTable.mockResolvedValue(
                qualifiedExplore,
            );

            await expect(
                previewDimensions([qualifiedDimension]),
            ).resolves.toEqual({
                yaml: 'amount_size:\n  label: Amount size\n  type: string\n  sql: ${marketing__table_a.dim_a}\n',
            });
            await writeDimensions([qualifiedDimension]);
            expect(updateFile).toHaveBeenCalledWith(
                expect.objectContaining({
                    content: EXPECTED_SCHEMA_YML_WITH_CUSTOM_DIMENSION.replace(
                        '${table_a.dim_a}',
                        '${marketing__table_a.dim_a}',
                    ),
                }),
            );
        });

        it('rejects a qualified dimension that needs a join absent from its model', async () => {
            const otherExplore = {
                ...exploreOwnedBy(primary),
                name: 'table_b',
                baseTable: 'table_b',
                joinedTables: [
                    {
                        table: qualifiedTable,
                        sqlOn: 'true',
                        compiledSqlOn: 'true',
                    },
                ],
                tables: {
                    table_b: owned('table_b', primary.uuid, primary.name),
                    [qualifiedTable]: {
                        ...qualifiedExplore.tables[qualifiedTable],
                        canonicalName: qualifiedTable,
                    },
                },
            };
            PROJECT_MODEL.findExploreContainingTable.mockResolvedValue(
                otherExplore,
            );
            PROJECT_MODEL.getExploreFromCache.mockResolvedValueOnce(
                qualifiedExplore,
            );
            PROJECT_MODEL.getExploreFromCache.mockResolvedValueOnce(
                qualifiedExplore,
            );
            const field = {
                ...qualifiedDimension,
                sql: 'concat(${marketing__table_a.dim_a}, ${table_b.dim_a})',
            };

            await expect(previewDimensions([field])).rejects.toThrow(
                /table_b.*table_a/,
            );
            await expect(writeDimensions([field])).rejects.toThrow(
                /table_b.*table_a/,
            );
            expectNoGitWrites();
        });

        it('rejects a qualified join reference missing from the target model with a plain name', async () => {
            PROJECT_MODEL.findExploreContainingTable.mockResolvedValue(
                exploreOwnedBy(marketing),
            );
            const field = {
                ...CUSTOM_DIMENSION,
                sql: 'concat(${table_a.dim_a}, ${finance__table_b.dim_a})',
            };

            await expect(previewDimensions([field])).rejects.toThrow(
                /finance__table_b.*table_a/,
            );
            await expect(writeDimensions([field])).rejects.toThrow(
                /finance__table_b.*table_a/,
            );
            expectNoGitWrites();
        });

        it('writes a qualified model to its own schema when both sources use the same model name', async () => {
            PROJECT_MODEL.findExploreContainingTable.mockResolvedValue(
                qualifiedExplore,
            );
            await PROJECT_MODEL.getExploreFromCache.withImplementation(
                () => ({ ymlPath: 'models/primary.yml' }),
                () =>
                    service.createPullRequest(
                        writebackUser,
                        'projectUuid',
                        "'",
                        {
                            type: 'customMetrics',
                            fields: [
                                { ...CUSTOM_METRIC, table: qualifiedTable },
                            ],
                        },
                    ),
            );

            expect(getFileContent).toHaveBeenCalledWith(
                expect.objectContaining({
                    repo: 'marketing',
                    fileName: `dbt/marketing/${qualifiedPath}`,
                }),
            );
            expect(updateFile).toHaveBeenCalledWith(
                expect.objectContaining({
                    repo: 'marketing',
                    fileName: `dbt/marketing/${qualifiedPath}`,
                    content: EXPECTED_SCHEMA_YML_WITH_CUSTOM_METRIC,
                }),
            );
        });

        it('previews a qualified model when no explore owns its original model name', async () => {
            PROJECT_MODEL.findExploreContainingTable.mockResolvedValueOnce(
                qualifiedExplore,
            );
            await PROJECT_MODEL.getExploreFromCache.withImplementation(
                () => {
                    throw new NotFoundError('Select a qualified explore');
                },
                async () => {
                    await expect(
                        service.previewCustomDimensions(
                            fromSession(writebackUser, 'session-cookie'),
                            'projectUuid',
                            [
                                {
                                    ...CUSTOM_DIMENSION,
                                    table: qualifiedTable,
                                    sql: '${marketing__table_a.dim_a}',
                                },
                            ],
                            "'",
                        ),
                    ).resolves.toEqual({
                        yaml: expect.stringContaining('amount_size:'),
                    });
                },
            );
            expect(
                PROJECT_MODEL.findExploreContainingTable,
            ).toHaveBeenCalledExactlyOnceWith('projectUuid', qualifiedTable);
            expect(getFileContent).toHaveBeenCalledWith(
                expect.objectContaining({
                    repo: 'marketing',
                    fileName: `dbt/marketing/${qualifiedPath}`,
                }),
            );
            expectNoGitWrites();
        });

        it('uses the source of a joined table rather than the source of the explore', async () => {
            PROJECT_MODEL.findExploreContainingTable.mockResolvedValue(
                exploreOwnedBy(primary, marketing),
            );

            await writeBackMetric('table_b');

            expect(createPullRequest).toHaveBeenCalledWith(
                expect.objectContaining({
                    owner: 'acme',
                    repo: 'marketing',
                    base: 'develop',
                }),
            );
        });

        it('uses the project connection for a model of the primary source', async () => {
            PROJECT_MODEL.findExploreContainingTable.mockResolvedValue(
                exploreOwnedBy(primary),
            );

            await writeBackMetric();

            expect(PROJECT_DBT_SOURCES_MODEL.getSources).not.toHaveBeenCalled();
            expect(getFileContent).toHaveBeenCalledWith(
                expect.objectContaining({
                    owner: 'owner',
                    repo: 'repo',
                    branch: 'main',
                    fileName: 'path/path/to/schema.yml',
                }),
            );
            expect(createPullRequest).toHaveBeenCalledWith(
                expect.objectContaining({
                    owner: 'owner',
                    repo: 'repo',
                    base: 'main',
                }),
            );
        });

        it('uses the project connection for an explore without a source', async () => {
            PROJECT_MODEL.findExploreContainingTable.mockResolvedValueOnce({
                ...EXPLORE,
                ymlPath: 'path/to/schema.yml',
            });
            await writeBackMetric();

            expect(PROJECT_MODEL.getDbtSourceIdentity).not.toHaveBeenCalled();
            expect(PROJECT_DBT_SOURCES_MODEL.getSources).not.toHaveBeenCalled();
            expect(createPullRequest).toHaveBeenCalledWith(
                expect.objectContaining({
                    owner: 'owner',
                    repo: 'repo',
                    base: 'main',
                }),
            );
        });

        it.each([
            {
                case: 'is no longer connected',
                sources: [financeSource],
                message:
                    'The source "Marketing" is no longer connected to this project',
            },
            {
                case: 'has a credential error',
                sources: [
                    {
                        ...marketingSource,
                        dbtConnection: null,
                        hasCredentialError: true,
                    },
                ],
                message:
                    'Lightdash cannot read the connection of dbt source "Marketing"',
            },
            {
                case: 'is not git-backed',
                sources: [
                    {
                        ...marketingSource,
                        dbtConnection: {
                            type: DbtProjectType.DBT,
                            project_dir: '/dbt',
                        },
                    },
                ],
                message:
                    'Explore write-back needs a GitHub, GitLab or Bitbucket repository. The dbt source "Marketing" is not connected to one.',
            },
        ])(
            'refuses a source that $case and names it',
            async ({ sources, message }) => {
                PROJECT_MODEL.findExploreContainingTable.mockResolvedValue(
                    exploreOwnedBy(marketing),
                );
                PROJECT_DBT_SOURCES_MODEL.getSources.mockResolvedValue(sources);

                const request = writeBackMetric();
                await expect(request).rejects.toBeInstanceOf(ParameterError);
                await expect(request).rejects.toThrow(message);
                expectNoGitCalls();
            },
        );

        it('refuses a source of another project', async () => {
            PROJECT_MODEL.findExploreContainingTable.mockResolvedValue(
                exploreOwnedBy({
                    uuid: 'other-project-source-uuid',
                    name: 'Other',
                }),
            );

            await expect(writeBackMetric()).rejects.toThrow(
                'The source "Other" is no longer connected to this project',
            );
            expect(PROJECT_DBT_SOURCES_MODEL.getSources).toHaveBeenCalledWith(
                'projectUuid',
            );
            expectNoGitCalls();
        });

        it('refuses custom fields from more than one source in one pull request', async () => {
            PROJECT_MODEL.findExploreContainingTable.mockResolvedValue(
                exploreOwnedBy(marketing),
            );

            await expect(
                service.createPullRequest(writebackUser, 'projectUuid', "'", {
                    type: 'customMetrics',
                    fields: [
                        CUSTOM_METRIC,
                        { ...CUSTOM_METRIC, name: 'other', table: 'table_b' },
                    ],
                }),
            ).rejects.toThrow(
                'Custom fields from more than one source cannot be written back in one pull request: source "Marketing", "Project dbt connection"',
            );
            expectNoGitCalls();
        });

        it('keeps the refusal on a project with several git-backed sources when the flag is off', async () => {
            setFlag(false);
            PROJECT_DBT_SOURCES_MODEL.getSources.mockResolvedValue([
                marketingSource,
            ]);
            PROJECT_MODEL.findExploreContainingTable.mockResolvedValue(
                exploreOwnedBy(marketing),
            );

            await expect(writeBackMetric()).rejects.toThrow(
                'Explore write-back cannot determine which dbt source owns this model on a project with multiple git-backed dbt sources: "Project dbt connection", "Marketing"',
            );
            expectNoGitCalls();
        });

        it('writes native Lightdash YAML to a Lightdash YAML additional source', async () => {
            const explore = exploreOwnedBy(marketing);
            PROJECT_MODEL.findExploreContainingTable.mockResolvedValue({
                ...explore,
                tables: {
                    ...explore.tables,
                    table_a: {
                        ...explore.tables.table_a,
                        ymlPath: 'models/nested/original.yaml',
                    },
                },
            });
            PROJECT_DBT_SOURCES_MODEL.getSources.mockResolvedValue([
                {
                    ...marketingSource,
                    dbtConnection: {
                        ...marketingSource.dbtConnection,
                        semanticLayer: 'lightdash',
                    },
                },
            ]);
            vi.mocked(getFileContent).mockResolvedValue({
                content: `type: model
name: table_a
sql_from: public.table_a
dimensions:
  - name: dim_a
    type: number
    sql: dim_a
`,
                sha: 'native-sha',
            });

            await writeBackMetric();

            expect(getFileContent).toHaveBeenCalledWith(
                expect.objectContaining({
                    repo: 'marketing',
                    fileName: 'dbt/marketing/models/nested/original.yaml',
                }),
            );
            expect(updateFile).toHaveBeenCalledWith(
                expect.objectContaining({
                    repo: 'marketing',
                    content: expect.stringContaining('new_metric:'),
                }),
            );
            expect(createPullRequest).toHaveBeenCalledWith(
                expect.objectContaining({
                    body: expect.stringContaining('native Lightdash model'),
                }),
            );
        });
    });
});

describe('Bitbucket project credentials', () => {
    const authorizedUser = {
        ...user,
        organizationUuid: 'organization',
        ability: new Ability<PossibleAbilities>([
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
    const createService = () => {
        const project = {
            name: 'Jaffle',
            organizationUuid: 'organization',
            dbtConnection: {
                type: DbtProjectType.BITBUCKET,
                repository: 'workspace/jaffle',
                username: 'bitbucket-user',
                personal_access_token: 'project-token',
                branch: 'main',
                project_sub_path: '/',
            },
        };
        const projectModel = {
            getSummary: vi
                .fn()
                .mockResolvedValue({ organizationUuid: 'organization' }),
            get: vi.fn().mockResolvedValue(project),
            getWithSensitiveFields: vi.fn().mockResolvedValue(project),
        };
        const service = new GitIntegrationService({
            lightdashConfig: lightdashConfigMock,
            analytics: analyticsMock,
            savedChartModel: SAVED_CHART_MODEL as unknown as SavedChartModel,
            projectModel: projectModel as unknown as ProjectModel,
            projectDbtSourcesModel:
                PROJECT_DBT_SOURCES_MODEL as unknown as ProjectDbtSourcesModel,
            spaceModel: SPACE_MODEL as unknown as SpaceModel,
            githubAppInstallationsModel:
                GITHUB_APP_MODEL as unknown as GithubAppInstallationsModel,
            githubAppService: {} as GithubAppService,
            pullRequestsModel: {} as PullRequestsModel,
            featureFlagModel: FEATURE_FLAG_MODEL,
        });
        return { service, projectModel };
    };

    it('resolves the current repository and project token for an authorized user', async () => {
        const { service } = createService();
        await expect(
            service.getBitbucketCredentials(authorizedUser, 'project'),
        ).resolves.toEqual({
            owner: 'workspace',
            repo: 'jaffle',
            token: 'project-token',
            type: DbtProjectType.BITBUCKET,
        });
    });

    it('rejects access to another organization before loading the token', async () => {
        const { service, projectModel } = createService();
        projectModel.getSummary.mockResolvedValue({
            organizationUuid: 'another-organization',
        });
        await expect(
            service.getBitbucketCredentials(authorizedUser, 'project'),
        ).rejects.toBeInstanceOf(ForbiddenError);
        expect(projectModel.getWithSensitiveFields).not.toHaveBeenCalled();
    });

    it('does not enable the generic Git writeback paths for Bitbucket', async () => {
        const { service, projectModel } = createService();
        await expect(
            service.getGitCredentials(authorizedUser, 'project'),
        ).rejects.toBeInstanceOf(ParameterError);
        expect(projectModel.getWithSensitiveFields).not.toHaveBeenCalled();
    });
});
