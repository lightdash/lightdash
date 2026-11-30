import { GetObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import { subject } from '@casl/ability';
import {
    ConflictError,
    DATA_APP_NEWER_VERSION_CODE,
    DATA_REFERENCE_EXTRACTOR_VERSION,
    DEFAULT_DATA_APP_CLAUDE_MODEL,
    DirectAccessResourceType,
    extractDataAppDataReferences,
    FeatureFlags,
    ForbiddenError,
    getCustomSqlFieldKey,
    getUserAbilityBuilder,
    LIGHTDASH_APP_PREVIEW_TOKEN_MAX_AGE_SECONDS,
    NotFoundError,
    OrganizationMemberRole,
    ParameterError,
    TooManyRequestsError,
    type DataAppCode,
    type DataAppDependencies,
    type ImportAppCodeRequestBody,
    type MetricQuery,
} from '@lightdash/common';
import ExecutionContext from 'node-execution-context';
import { createHash } from 'node:crypto';
import { Readable } from 'node:stream';
import { extract as tarExtract, pack as tarPack } from 'tar-stream';
import { getQueryRequestContext } from '../../../logging/winston';
import { mintPreviewToken } from '../../../routers/appPreviewToken';
import { buildAppThumbnailClientMock } from '../../clients/AppThumbnailClient.mock';
import { MockSandbox } from '../SandboxRuntime/SandboxRuntime.mock';
import { AppGenerateService } from './AppGenerateService';
import { featureFlagModelWith } from './AppGenerateService.mock';
import { ZERO_CLAUDE_USAGE } from './ClaudeStreamProcessor';
import {
    TEMPLATE_DEPENDENCIES,
    TEMPLATE_DEV_DEPENDENCIES,
    TEMPLATE_SCRIPTS,
} from './templateDependencies';

vi.mock('e2b', () => ({
    Sandbox: class {},
    CommandExitError: class extends Error {},
    ALL_TRAFFIC: '*',
}));
vi.mock('ai', async (importOriginal) => ({
    ...(await importOriginal<typeof import('ai')>()),
    generateText: vi.fn(),
}));

const PROJECT_UUID = 'proj-uuid-1';
const PROJECT_ORG_UUID = 'org-uuid-project'; // org derived from the project
const USER_ORG_UUID = 'org-uuid-user'; // org from the user session (different)
const USER_UUID = 'user-uuid-1';
const NEW_APP_UUID = 'new-app-uuid';
// As-code uploads always open thread 1 as an import.
const IMPORT_THREAD = { origin: 'import', aiThreadUuid: null };
const NEW_APP_SLUG = 'new-app-slug';
const EXISTING_APP_UUID = 'existing-app-uuid';
const EXISTING_APP_SLUG = 'existing-app-slug';

const makeUser = () =>
    ({
        userUuid: USER_UUID,
        organizationUuid: USER_ORG_UUID,
    }) as never;

const makeCode = (
    files?: DataAppCode['files'],
    manifestOverrides?: Partial<DataAppCode['manifest']>,
): DataAppCode => ({
    manifest: {
        codeVersion: 1,
        appUuid: 'some-uuid',
        projectUuid: PROJECT_UUID,
        version: 1,
        name: 'Test App',
        description: 'A test app',
        template: null,
        downloadedAt: new Date().toISOString(),
        ...manifestOverrides,
    },
    files: files ?? [
        {
            path: 'src/index.tsx',
            contentBase64: Buffer.from('hello').toString('base64'),
        },
        {
            path: 'src/App.tsx',
            contentBase64: Buffer.from('world').toString('base64'),
        },
    ],
});

const VIZ_SCHEMA = {
    fields: [
        {
            name: 'category',
            label: 'Category',
            type: 'dimension' as const,
            required: true,
        },
        {
            name: 'value',
            label: 'Value',
            type: 'metric' as const,
            required: true,
        },
    ],
    configOptions: [],
    colorPalette: null,
};

const makeDeps = (
    customDeps: Record<string, string> = {},
    opts: {
        sdkVersion?: string;
        lockfile?: string;
        packageJsonOverrides?: Record<string, unknown>;
    } = {},
): DataAppDependencies => {
    const dependencies = {
        ...TEMPLATE_DEPENDENCIES,
        '@lightdash/query-sdk': opts.sdkVersion ?? '0.999.0',
        ...customDeps,
    };
    return {
        packageJson: JSON.stringify({
            dependencies,
            ...opts.packageJsonOverrides,
        }),
        lockfile:
            opts.lockfile ??
            `lockfileVersion: '9.0'\n# ${Object.keys(dependencies).join(' ')}\n`,
    };
};

const makeExistingApp = () => ({
    app_id: EXISTING_APP_UUID,
    project_uuid: PROJECT_UUID,
    space_uuid: null,
    created_by_user_uuid: USER_UUID,
    organization_uuid: PROJECT_ORG_UUID,
    name: 'Test App',
    description: 'A test app',
    slug: EXISTING_APP_SLUG,
    registry_slug: null,
});

const s3SendSpy = vi.fn().mockResolvedValue({});

const makeSingleSourceTar = async (content: string): Promise<Buffer> =>
    new Promise((resolve, reject) => {
        const packer = tarPack();
        const chunks: Buffer[] = [];
        packer.on('data', (chunk: Buffer) => chunks.push(chunk));
        packer.on('end', () => resolve(Buffer.concat(chunks)));
        packer.on('error', reject);
        packer.entry({ name: 'src/App.tsx' }, content);
        packer.finalize();
    });

function buildService(
    opts: {
        customDependenciesOrgEnabled?: boolean;
        canManageDataAppDependencies?: boolean;
        dataAppsEnabled?: boolean;
        chartStudioAvailable?: boolean;
        consumerAccessEnabled?: boolean;
    } = {},
) {
    const appModel = {
        findApp: vi.fn(),
        findAppBySlug: vi.fn(),
        getApp: vi.fn(),
        createWithVersion: vi.fn().mockResolvedValue({
            app: { app_id: NEW_APP_UUID, slug: NEW_APP_SLUG },
            version: { version: 1 },
        }),
        createVersion: vi.fn().mockResolvedValue({ version: 1 }),
        getLatestVersion: vi.fn().mockResolvedValue(null),
        getVersion: vi.fn().mockResolvedValue(null),
        getLatestReadyVersion: vi.fn().mockResolvedValue(null),
        freezeVersionConsumerDataReferences: vi
            .fn()
            .mockResolvedValue(undefined),
        countInProgressVersionsForProject: vi.fn().mockResolvedValue(0),
        updateVersionDataReferences: vi.fn().mockResolvedValue(undefined),
        updateVersionStatusIfInProgress: vi.fn().mockResolvedValue(true),
        recordBuildNarration: vi.fn().mockResolvedValue(undefined),
        updateApp: vi.fn().mockResolvedValue({}),
        moveToSpace: vi.fn().mockResolvedValue(undefined),
    };

    const coderService = {
        getOrCreateSpace: vi.fn().mockResolvedValue({
            space: { uuid: 'resolved-space-uuid' },
            created: false,
        }),
        prepareDirectAccessReplace: vi.fn().mockResolvedValue(null),
        assertCanApplyDirectAccessPolicy: vi.fn().mockResolvedValue(undefined),
        applyDirectAccessPolicy: vi.fn().mockResolvedValue(undefined),
    };

    const schedulerClient = {
        appBuildFromSource: vi.fn().mockResolvedValue({ jobId: 'job-1' }),
    };

    const featureFlagModel = featureFlagModelWith({
        [FeatureFlags.EnableDataApps]: opts.dataAppsEnabled ?? true,
        [FeatureFlags.DataAppConsumerAccess]:
            opts.consumerAccessEnabled ?? true,
    });

    const organizationSettingsModel = {
        get: vi.fn().mockResolvedValue({
            dataAppCustomDependenciesEnabled:
                opts.customDependenciesOrgEnabled ?? true,
        }),
    };

    const projectModel = {
        getSummary: vi.fn().mockResolvedValue({
            organizationUuid: PROJECT_ORG_UUID,
            projectUuid: PROJECT_UUID,
        }),
        getExploreFromCache: vi.fn().mockResolvedValue({ baseTable: 'orders' }),
    };

    const spacePermissionService = {
        resolveAccess: vi.fn().mockResolvedValue({}),
        can: vi.fn().mockResolvedValue(true),
    };

    const spaceModel = {
        getSpaceSummary: vi.fn(),
    };

    const lightdashConfig = {
        lightdashSecrets: {
            active: 'test-lightdash-secret',
            fallbacks: [],
            all: ['test-lightdash-secret'],
        },
        appRuntime: {
            dependencyRegistryHosts: ['registry.npmjs.org'],
            dependencyMinReleaseAgeDays: 0,
            // Off in these gate-focused tests so no upload attempts a real
            // OSV call; the malware guard has its own unit tests.
            dependencyMalwareCheckEnabled: false,
        },
    };

    const analytics = { track: vi.fn() };

    const externalConnectionModel = {
        findBySlug: vi.fn().mockResolvedValue(undefined),
        replaceAppLinks: vi.fn().mockResolvedValue(undefined),
    };

    const service = new AppGenerateService({
        agentActionLogModel: { insert: vi.fn().mockResolvedValue(undefined) },
        aiCreditService: { assertAiCreditsAvailable: async () => undefined },
        lightdashConfig: lightdashConfig as never,
        analytics: analytics as never,
        analyticsModel: {} as never,
        catalogModel: {} as never,
        userModel: {} as never,
        appModel: appModel as never,
        featureFlagModel: featureFlagModel as never,
        organizationDesignModel: {} as never,
        organizationSettingsModel: organizationSettingsModel as never,
        pinnedListModel: {} as never,
        projectModel: projectModel as never,
        projectParametersModel: {} as never,
        spaceModel: spaceModel as never,
        savedChartModel: {} as never,
        schedulerClient: schedulerClient as never,
        savedChartService: {} as never,
        spacePermissionService: spacePermissionService as never,
        coderService: coderService as never,
        documentService: {} as never,
        composerChartService: {} as never,
        dashboardService: {} as never,
        projectService: {} as never,
        promoteService: {} as never,
        externalConnectionModel: externalConnectionModel as never,
        sandboxRegistryModel: {} as never,
        orgAiCopilotConfigResolver: {} as never,
        sandboxManager: null,
        appRuntimeS3: null,
        appThumbnailClient: buildAppThumbnailClientMock(),
        chartRegistryClient: {} as never,
        contentDraftModel: {} as never,
        contentVerificationModel: {
            getByContent: async () => null,
            verify: async () => undefined,
            unverify: async () => undefined,
        } as never,
    });
    vi.spyOn(service, 'isChartStudioAvailable').mockReturnValue(
        opts.chartStudioAvailable ?? true,
    );

    // Stub ability checks to allow everything
    vi.spyOn(
        service as unknown as { createAuditedAbility: () => unknown },
        'createAuditedAbility',
    ).mockReturnValue({
        can: () => true,
        cannot: () => false,
    });

    // Stub getS3Client to return our spy
    vi.spyOn(
        service as unknown as { getS3Client: () => unknown },
        'getS3Client',
    ).mockReturnValue({
        client: { send: s3SendSpy },
        bucket: 'test-bucket',
    });

    // The DataAppDependency role gate resolves through createAuditedAbility
    // (stubbed to allow everything above). Override just that check when a
    // test needs a non-admin actor.
    if (opts.canManageDataAppDependencies === false) {
        vi.spyOn(
            service as unknown as {
                assertCanManageDataAppDependencies: () => void;
            },
            'assertCanManageDataAppDependencies',
        ).mockImplementation(() => {
            throw new ForbiddenError(
                'You do not have permission to add custom dependencies to data apps. This requires an admin role.',
            );
        });
    }

    return {
        service,
        appModel,
        schedulerClient,
        analytics,
        organizationSettingsModel,
        externalConnectionModel,
        coderService,
        spaceModel,
        spacePermissionService,
    };
}

describe('AppGenerateService custom SQL build repair', () => {
    const dynamicSource = `
        import { query } from '@lightdash/query-sdk';
        const makeMetric = () => ({name: 'total', table: 'orders', type: 'sum', sql: '1'});
        query('orders').additionalMetrics([makeMetric()]).metrics(['total']);
    `;
    const literalSource = `
        import { query } from '@lightdash/query-sdk';
        query('orders').additionalMetrics([{name: 'total', table: 'orders', type: 'sum', sql: '1'}]).metrics(['total']);
    `;

    async function setup(sources: string[]) {
        const { service } = buildService();
        const sandbox = new MockSandbox('sql-build-test');
        const archives = await Promise.all(sources.map(makeSingleSourceTar));
        const readBytes = vi.spyOn(sandbox.files, 'readBytes');
        readBytes.mockResolvedValue(archives[archives.length - 1]);
        for (const archive of archives)
            readBytes.mockResolvedValueOnce(archive);
        const write = vi.spyOn(sandbox.files, 'write');
        const run = vi.spyOn(sandbox.commands, 'run');
        const generate = vi
            .spyOn(
                service as unknown as {
                    runCodingAgentGeneration: () => Promise<{
                        durationMs: number;
                        usage: typeof ZERO_CLAUDE_USAGE;
                    }>;
                },
                'runCodingAgentGeneration',
            )
            .mockResolvedValue({ durationMs: 1, usage: ZERO_CLAUDE_USAGE });
        return {
            generate,
            write,
            run,
            readBytes,
            build: () =>
                service['runBuildWithAutoFix'](
                    sandbox,
                    EXISTING_APP_UUID,
                    1,
                    null,
                    {},
                    DEFAULT_DATA_APP_CLAUDE_MODEL,
                    'low',
                ),
        };
    }

    it('repairs unresolved custom SQL after a successful compile and validates the new source', async () => {
        const { build, generate, write, run, readBytes } = await setup([
            dynamicSource,
            literalSource,
        ]);
        await expect(build()).resolves.toMatchObject({ fixAttempts: 1 });
        expect(generate).toHaveBeenCalledOnce();
        expect(readBytes).toHaveBeenCalledTimes(2);
        expect(
            run.mock.calls.filter(([command]) => command === 'pnpm build'),
        ).toHaveLength(2);
        expect(write).toHaveBeenCalledWith(
            '/tmp/prompt.txt',
            expect.stringContaining('src/App.tsx:'),
        );
        expect(write).toHaveBeenCalledWith(
            '/tmp/prompt.txt',
            expect.stringContaining('Preserve the requested calculations'),
        );
    });

    it('fails the build after the bounded repair attempts leave SQL unresolved', async () => {
        const { build, generate } = await setup([dynamicSource]);
        await expect(build()).rejects.toThrow(
            'App validation failed after 2 auto-fix attempt(s): Custom SQL could not be verified',
        );
        expect(generate).toHaveBeenCalledTimes(2);
    });

    it('allows dynamic filters when custom SQL is fully captured', async () => {
        const { build, generate } = await setup([
            literalSource.replace(
                ".metrics(['total'])",
                ".metrics(['total']).filters(filtersFor('orders'))",
            ),
        ]);
        await expect(build()).resolves.toMatchObject({ fixAttempts: 0 });
        expect(generate).not.toHaveBeenCalled();
    });

    it('repairs an unresolved explore even when the SQL itself is literal', async () => {
        const { build, generate } = await setup([
            literalSource.replace("query('orders')", 'query(getExplore())'),
            literalSource,
        ]);
        await expect(build()).resolves.toMatchObject({ fixAttempts: 1 });
        expect(generate).toHaveBeenCalledOnce();
    });

    it.each(['compile', 'placeholder'])(
        'preserves repair of %s failures before checking SQL',
        async (failure) => {
            const { build, run, write } = await setup([literalSource]);
            if (failure === 'compile') {
                run.mockResolvedValueOnce({
                    exitCode: 1,
                    stdout: '',
                    stderr: 'Syntax error',
                });
            } else {
                run.mockResolvedValueOnce({
                    exitCode: 0,
                    stdout: '',
                    stderr: '',
                }).mockResolvedValueOnce({
                    exitCode: 0,
                    stdout: '/app/dist/assets/index.js',
                    stderr: '',
                });
            }
            await expect(build()).resolves.toMatchObject({ fixAttempts: 1 });
            expect(write).toHaveBeenCalledWith(
                '/tmp/prompt.txt',
                expect.stringContaining(
                    failure === 'compile'
                        ? 'Syntax error'
                        : 'still renders the placeholder',
                ),
            );
        },
    );
});

describe('AppGenerateService.importAppCode', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        s3SendSpy.mockResolvedValue({});
    });

    it('create mode: creates a new app with version 1 and enqueues build', async () => {
        const { service, appModel, schedulerClient, analytics } =
            buildService();

        appModel.findApp.mockResolvedValue(undefined); // no existing app

        const result = await service.importAppCode(makeUser(), PROJECT_UUID, {
            code: makeCode(),
        } as ImportAppCodeRequestBody);

        expect(result.action).toBe('create');
        expect(result.version).toBe(1);
        expect(result.appUuid).toBe(NEW_APP_UUID);
        expect(result.slug).toBe(NEW_APP_SLUG);

        // createWithVersion called with pending status
        expect(appModel.createWithVersion).toHaveBeenCalledWith(
            expect.objectContaining({ project_uuid: PROJECT_UUID }),
            { version: 1, prompt: '' },
            'pending',
            expect.any(Object),
            undefined, // no declared dependencies
            undefined, // no viz schema
            { forceSlug: true, thread: IMPORT_THREAD, vizPreview: null },
        );

        // S3 PutObjectCommand sent for source.tar
        expect(s3SendSpy).toHaveBeenCalledOnce();
        const putArg = s3SendSpy.mock.calls[0][0];
        expect(putArg.input.Key).toMatch(
            new RegExp(`apps/${NEW_APP_UUID}/versions/1/source\\.tar$`),
        );
        expect(putArg.input.Bucket).toBe('test-bucket');

        // scheduler enqueued with project org, not user's org
        expect(schedulerClient.appBuildFromSource).toHaveBeenCalledWith({
            appUuid: NEW_APP_UUID,
            version: 1,
            projectUuid: PROJECT_UUID,
            organizationUuid: PROJECT_ORG_UUID,
            userUuid: USER_UUID,
        });
        expect(schedulerClient.appBuildFromSource).not.toHaveBeenCalledWith(
            expect.objectContaining({ organizationUuid: USER_ORG_UUID }),
        );

        expect(analytics.track).toHaveBeenCalledWith({
            event: 'data_app.uploaded',
            userId: USER_UUID,
            properties: expect.objectContaining({
                organizationId: PROJECT_ORG_UUID,
                projectId: PROJECT_UUID,
                appUuid: NEW_APP_UUID,
                version: 1,
                action: 'create',
                sourceFileCount: 2,
                hasCustomDependencies: false,
                customDependencyCount: 0,
                customDependencies: [],
            }),
        });
    });

    it('freezes the consumer snapshot from the build-time extraction', async () => {
        const { service, appModel } = buildService();
        appModel.findApp.mockResolvedValue(undefined);

        await service.importAppCode(makeUser(), PROJECT_UUID, {
            code: makeCode([
                {
                    path: 'src/App.tsx',
                    contentBase64: Buffer.from(
                        `import { query } from '@lightdash/query-sdk';
                         query('orders').metrics(['orders_total_sales']);`,
                    ).toString('base64'),
                },
            ]),
        } as ImportAppCodeRequestBody);

        const [[, , persisted]] =
            appModel.updateVersionDataReferences.mock.calls;
        expect(
            appModel.freezeVersionConsumerDataReferences,
        ).toHaveBeenCalledWith(NEW_APP_UUID, 1, persisted);
    });

    it('persists extracted references with the extractor version', async () => {
        const { service, appModel } = buildService();
        appModel.findApp.mockResolvedValue(undefined);

        await service.importAppCode(makeUser(), PROJECT_UUID, {
            code: makeCode([
                {
                    path: 'src/App.tsx',
                    contentBase64: Buffer.from(
                        `import { query } from '@lightdash/query-sdk';
                         query('orders').metrics(['orders_total_sales']);`,
                    ).toString('base64'),
                },
            ]),
        } as ImportAppCodeRequestBody);

        expect(appModel.updateVersionDataReferences).toHaveBeenCalledWith(
            NEW_APP_UUID,
            1,
            {
                extractorVersion: DATA_REFERENCE_EXTRACTOR_VERSION,
                references: [
                    expect.objectContaining({
                        kind: 'query',
                        explore: 'orders',
                        metrics: ['orders_total_sales'],
                    }),
                ],
                parseErrors: [],
                stats: {
                    callSites: 1,
                    fullyResolved: 1,
                    partiallyResolved: 0,
                    unresolved: 0,
                },
                usesAiAnalysis: false,
                registersPdfExport: false,
            },
        );
    });

    it('append mode: authorizes the access policy after the space move, against the new location', async () => {
        const { service, appModel, coderService } = buildService();
        appModel.findApp.mockResolvedValue({
            ...makeExistingApp(),
            space_uuid: 'old-space-uuid',
        });
        appModel.getLatestVersion.mockResolvedValue({ version: 4 });
        coderService.prepareDirectAccessReplace.mockResolvedValue([]);

        await service.importAppCode(makeUser(), PROJECT_UUID, {
            code: makeCode(undefined, {
                spaceSlug: 'sales/q3-reports',
                access: { users: [], groups: [] },
            }),
            targetAppUuid: EXISTING_APP_UUID,
        } as ImportAppCodeRequestBody);

        expect(appModel.moveToSpace).toHaveBeenCalledOnce();
        expect(
            coderService.assertCanApplyDirectAccessPolicy,
        ).toHaveBeenCalledOnce();
        const [moveOrder] = appModel.moveToSpace.mock.invocationCallOrder;
        const [preflightOrder] =
            coderService.assertCanApplyDirectAccessPolicy.mock
                .invocationCallOrder;
        const [createOrder] = appModel.createVersion.mock.invocationCallOrder;
        expect(moveOrder).toBeLessThan(preflightOrder);
        expect(preflightOrder).toBeLessThan(createOrder);
    });

    it('append mode: does not create a version when the uploader cannot manage the access policy', async () => {
        const { service, appModel, coderService, schedulerClient } =
            buildService();
        appModel.findApp.mockResolvedValue(makeExistingApp());
        appModel.getLatestVersion.mockResolvedValue({ version: 4 });
        coderService.prepareDirectAccessReplace.mockResolvedValue([]);
        coderService.assertCanApplyDirectAccessPolicy.mockRejectedValue(
            new ForbiddenError(
                'You do not have permission to manage direct access for this resource',
            ),
        );

        const rejection = service.importAppCode(makeUser(), PROJECT_UUID, {
            targetAppUuid: EXISTING_APP_UUID,
            code: makeCode(undefined, {
                access: { users: [], groups: [] },
            }),
        } as ImportAppCodeRequestBody);
        await expect(rejection).rejects.toThrow(ForbiddenError);
        await expect(rejection).rejects.toThrow(
            /Cannot apply the access block in lightdash-app\.yml for app "[^"]+": You do not have permission to manage direct access for this resource\. Remove the access block/,
        );

        expect(
            coderService.assertCanApplyDirectAccessPolicy,
        ).toHaveBeenCalledWith(
            expect.anything(),
            PROJECT_UUID,
            DirectAccessResourceType.APP,
            EXISTING_APP_UUID,
        );
        expect(appModel.createVersion).not.toHaveBeenCalled();
        expect(appModel.updateVersionStatusIfInProgress).not.toHaveBeenCalled();
        expect(schedulerClient.appBuildFromSource).not.toHaveBeenCalled();
    });

    it('create mode: marks the new version error when a step after creation fails', async () => {
        const { service, appModel, coderService, schedulerClient } =
            buildService();
        appModel.findApp.mockResolvedValue(undefined);
        coderService.prepareDirectAccessReplace.mockResolvedValue([]);
        coderService.applyDirectAccessPolicy.mockRejectedValue(
            new ForbiddenError('policy rejected'),
        );

        await expect(
            service.importAppCode(makeUser(), PROJECT_UUID, {
                code: makeCode(undefined, {
                    access: { users: [], groups: [] },
                }),
            } as ImportAppCodeRequestBody),
        ).rejects.toThrow(
            /Cannot apply the access block in lightdash-app\.yml for app "[^"]+": policy rejected\./,
        );

        expect(appModel.updateVersionStatusIfInProgress).toHaveBeenCalledWith(
            NEW_APP_UUID,
            1,
            'error',
            expect.stringContaining('policy rejected'),
            'Upload failed before the build started',
        );
        expect(schedulerClient.appBuildFromSource).not.toHaveBeenCalled();
    });

    it('append mode: marks the version error when the source upload to storage fails', async () => {
        const { service, appModel, schedulerClient, analytics } =
            buildService();
        appModel.findApp.mockResolvedValue(makeExistingApp());
        appModel.getLatestVersion.mockResolvedValue({ version: 4 });
        appModel.createVersion.mockResolvedValue({ version: 5 });
        s3SendSpy.mockRejectedValueOnce(new Error('S3 unavailable'));

        await expect(
            service.importAppCode(makeUser(), PROJECT_UUID, {
                targetAppUuid: EXISTING_APP_UUID,
                code: makeCode(),
            } as ImportAppCodeRequestBody),
        ).rejects.toThrow('S3 unavailable');

        expect(appModel.createVersion).toHaveBeenCalledOnce();
        expect(appModel.updateVersionStatusIfInProgress).toHaveBeenCalledWith(
            EXISTING_APP_UUID,
            5,
            'error',
            expect.stringContaining('S3 unavailable'),
            'Upload failed before the build started',
        );
        expect(schedulerClient.appBuildFromSource).not.toHaveBeenCalled();
        expect(analytics.track).not.toHaveBeenCalled();
    });

    it('append mode: marks the version error when unverifying the app fails', async () => {
        const { service, appModel, schedulerClient } = buildService();
        appModel.findApp.mockResolvedValue(makeExistingApp());
        appModel.getLatestVersion.mockResolvedValue({ version: 4 });
        appModel.createVersion.mockResolvedValue({ version: 5 });
        vi.spyOn(
            service as unknown as {
                unverifyAppIfNotPreserved: () => Promise<void>;
            },
            'unverifyAppIfNotPreserved',
        ).mockRejectedValue(new Error('verification store unavailable'));

        await expect(
            service.importAppCode(makeUser(), PROJECT_UUID, {
                targetAppUuid: EXISTING_APP_UUID,
                code: makeCode(),
            } as ImportAppCodeRequestBody),
        ).rejects.toThrow('verification store unavailable');

        expect(appModel.createVersion).toHaveBeenCalledOnce();
        expect(appModel.updateVersionStatusIfInProgress).toHaveBeenCalledWith(
            EXISTING_APP_UUID,
            5,
            'error',
            expect.stringContaining('verification store unavailable'),
            'Upload failed before the build started',
        );
        expect(schedulerClient.appBuildFromSource).not.toHaveBeenCalled();
    });

    it('append mode: appends version 5 when latest is 4 and enqueues build', async () => {
        const { service, appModel, schedulerClient } = buildService();

        const existingApp = {
            app_id: EXISTING_APP_UUID,
            project_uuid: PROJECT_UUID,
            space_uuid: null,
            created_by_user_uuid: USER_UUID,
            organization_uuid: PROJECT_ORG_UUID,
            name: 'Test App',
            description: 'A test app',
            slug: EXISTING_APP_SLUG,
            registry_slug: null,
        };
        appModel.findApp.mockResolvedValue(existingApp);
        appModel.getLatestVersion.mockResolvedValue({ version: 4 });

        const result = await service.importAppCode(makeUser(), PROJECT_UUID, {
            code: makeCode(),
            targetAppUuid: EXISTING_APP_UUID,
        } as ImportAppCodeRequestBody);

        expect(result.action).toBe('append');
        expect(result.version).toBe(5);
        expect(result.appUuid).toBe(EXISTING_APP_UUID);
        expect(result.slug).toBe(EXISTING_APP_SLUG);

        // createVersion called with pending status and version 5
        expect(appModel.createVersion).toHaveBeenCalledWith(
            EXISTING_APP_UUID,
            { version: 5, prompt: '' },
            'pending',
            USER_UUID,
            expect.any(Object),
            undefined, // no declared dependencies
            undefined, // no viz schema
            { vizPreview: null },
        );

        // scheduler enqueued with version 5 and project org, not user's org
        expect(schedulerClient.appBuildFromSource).toHaveBeenCalledWith({
            appUuid: EXISTING_APP_UUID,
            version: 5,
            projectUuid: PROJECT_UUID,
            organizationUuid: PROJECT_ORG_UUID,
            userUuid: USER_UUID,
        });
        expect(schedulerClient.appBuildFromSource).not.toHaveBeenCalledWith(
            expect.objectContaining({ organizationUuid: USER_ORG_UUID }),
        );
    });

    it('create mode: places the app in the manifest spaceSlug space', async () => {
        const { service, appModel, coderService } = buildService();
        appModel.findApp.mockResolvedValue(undefined);

        await service.importAppCode(makeUser(), PROJECT_UUID, {
            code: makeCode(undefined, { spaceSlug: 'sales/q3-reports' }),
        } as ImportAppCodeRequestBody);

        expect(coderService.getOrCreateSpace).toHaveBeenCalledWith(
            PROJECT_UUID,
            'sales/q3-reports',
            expect.anything(),
            undefined,
            undefined,
            undefined,
            true,
        );
        expect(appModel.createWithVersion).toHaveBeenCalledWith(
            expect.objectContaining({ space_uuid: 'resolved-space-uuid' }),
            expect.anything(),
            'pending',
            expect.any(Object),
            undefined,
            undefined,
            { forceSlug: true, thread: IMPORT_THREAD, vizPreview: null },
        );
    });

    it('create mode: an explicit body spaceUuid wins over the manifest spaceSlug', async () => {
        const { service, appModel, coderService } = buildService();
        appModel.findApp.mockResolvedValue(undefined);

        await service.importAppCode(makeUser(), PROJECT_UUID, {
            code: makeCode(undefined, { spaceSlug: 'sales/q3-reports' }),
            spaceUuid: 'explicit-space-uuid',
        } as ImportAppCodeRequestBody);

        expect(coderService.getOrCreateSpace).not.toHaveBeenCalled();
        expect(appModel.createWithVersion).toHaveBeenCalledWith(
            expect.objectContaining({ space_uuid: 'explicit-space-uuid' }),
            expect.anything(),
            'pending',
            expect.any(Object),
            undefined,
            undefined,
            { forceSlug: true, thread: IMPORT_THREAD, vizPreview: null },
        );
    });

    it('append mode: moves the app when the manifest spaceSlug resolves elsewhere', async () => {
        const { service, appModel } = buildService();
        appModel.findApp.mockResolvedValue({
            app_id: EXISTING_APP_UUID,
            project_uuid: PROJECT_UUID,
            space_uuid: 'old-space-uuid',
            created_by_user_uuid: USER_UUID,
            organization_uuid: PROJECT_ORG_UUID,
            name: 'Test App',
            description: 'A test app',
            slug: EXISTING_APP_SLUG,
            registry_slug: null,
        });
        appModel.getLatestVersion.mockResolvedValue({ version: 4 });

        await service.importAppCode(makeUser(), PROJECT_UUID, {
            code: makeCode(undefined, { spaceSlug: 'sales/q3-reports' }),
            targetAppUuid: EXISTING_APP_UUID,
        } as ImportAppCodeRequestBody);

        expect(appModel.moveToSpace).toHaveBeenCalledWith({
            appId: EXISTING_APP_UUID,
            projectUuid: PROJECT_UUID,
            targetSpaceUuid: 'resolved-space-uuid',
        });
    });

    it('append mode: no move when the manifest spaceSlug resolves to the current space', async () => {
        const { service, appModel } = buildService();
        appModel.findApp.mockResolvedValue({
            app_id: EXISTING_APP_UUID,
            project_uuid: PROJECT_UUID,
            space_uuid: 'resolved-space-uuid',
            created_by_user_uuid: USER_UUID,
            organization_uuid: PROJECT_ORG_UUID,
            name: 'Test App',
            description: 'A test app',
            slug: EXISTING_APP_SLUG,
            registry_slug: null,
        });
        appModel.getLatestVersion.mockResolvedValue({ version: 4 });

        await service.importAppCode(makeUser(), PROJECT_UUID, {
            code: makeCode(undefined, { spaceSlug: 'sales/q3-reports' }),
            targetAppUuid: EXISTING_APP_UUID,
        } as ImportAppCodeRequestBody);

        expect(appModel.moveToSpace).not.toHaveBeenCalled();
    });

    it('append mode: leaves placement untouched when the manifest has no spaceSlug', async () => {
        const { service, appModel, coderService } = buildService();
        appModel.findApp.mockResolvedValue({
            app_id: EXISTING_APP_UUID,
            project_uuid: PROJECT_UUID,
            space_uuid: 'old-space-uuid',
            created_by_user_uuid: USER_UUID,
            organization_uuid: PROJECT_ORG_UUID,
            name: 'Test App',
            description: 'A test app',
            slug: EXISTING_APP_SLUG,
            registry_slug: null,
        });
        appModel.getLatestVersion.mockResolvedValue({ version: 4 });

        await service.importAppCode(makeUser(), PROJECT_UUID, {
            code: makeCode(),
            targetAppUuid: EXISTING_APP_UUID,
        } as ImportAppCodeRequestBody);

        expect(coderService.getOrCreateSpace).not.toHaveBeenCalled();
        expect(appModel.moveToSpace).not.toHaveBeenCalled();
    });

    describe('UUID-shaped manifest spaceSlug', () => {
        const SPACE_UUID = '4c2874fc-eda2-457c-828d-a81038748d46';

        it('rejects instead of creating a space, and names the real path to a viewer', async () => {
            const { service, appModel, coderService, spaceModel } =
                buildService();
            appModel.findApp.mockResolvedValue(undefined);
            spaceModel.getSpaceSummary.mockResolvedValue({
                uuid: SPACE_UUID,
                path: 'finance.monthly_reports',
            });

            const result = service.importAppCode(makeUser(), PROJECT_UUID, {
                code: makeCode(undefined, { spaceSlug: SPACE_UUID }),
            } as ImportAppCodeRequestBody);

            await expect(result).rejects.toThrow(ParameterError);
            await expect(result).rejects.toThrow(
                'Use spaceSlug: finance/monthly-reports',
            );
            expect(spaceModel.getSpaceSummary).toHaveBeenCalledWith(
                SPACE_UUID,
                { projectUuid: PROJECT_UUID },
            );
            expect(coderService.getOrCreateSpace).not.toHaveBeenCalled();
            expect(appModel.createWithVersion).not.toHaveBeenCalled();
        });

        it('does not reveal the path to someone who cannot view the space', async () => {
            const {
                service,
                appModel,
                coderService,
                spaceModel,
                spacePermissionService,
            } = buildService();
            appModel.findApp.mockResolvedValue({
                ...makeExistingApp(),
                space_uuid: 'old-space-uuid',
            });
            spaceModel.getSpaceSummary.mockResolvedValue({
                uuid: SPACE_UUID,
                path: 'finance.monthly_reports',
            });
            spacePermissionService.can.mockResolvedValue(false);

            const result = service.importAppCode(makeUser(), PROJECT_UUID, {
                code: makeCode(undefined, { spaceSlug: SPACE_UUID }),
                targetAppUuid: EXISTING_APP_UUID,
            } as ImportAppCodeRequestBody);

            await expect(result).rejects.toThrow(
                'expects a space path like "parent/child"',
            );
            await expect(result).rejects.not.toThrow('finance');
            expect(coderService.getOrCreateSpace).not.toHaveBeenCalled();
            expect(appModel.moveToSpace).not.toHaveBeenCalled();
            expect(appModel.createVersion).not.toHaveBeenCalled();
        });

        it('rejects with the generic message when the UUID is not a space in this project', async () => {
            const { service, appModel, spaceModel } = buildService();
            appModel.findApp.mockResolvedValue(undefined);
            spaceModel.getSpaceSummary.mockRejectedValue(
                new NotFoundError('missing'),
            );

            await expect(
                service.importAppCode(makeUser(), PROJECT_UUID, {
                    code: makeCode(undefined, { spaceSlug: SPACE_UUID }),
                } as ImportAppCodeRequestBody),
            ).rejects.toThrow('expects a space path like "parent/child"');
        });
    });

    it('create mode: a custom chart type is created spaceless and warns when a space was requested', async () => {
        const { service, appModel, coderService } = buildService();
        appModel.findApp.mockResolvedValue(undefined);

        const result = await service.importAppCode(makeUser(), PROJECT_UUID, {
            code: makeCode(undefined, {
                template: 'data_app_viz',
                vizSchema: VIZ_SCHEMA,
                spaceSlug: 'sales/q3-reports',
            }),
            spaceUuid: 'explicit-space-uuid',
        } as ImportAppCodeRequestBody);

        expect(coderService.getOrCreateSpace).not.toHaveBeenCalled();
        expect(appModel.createWithVersion).toHaveBeenCalledWith(
            expect.objectContaining({ space_uuid: null }),
            expect.anything(),
            'pending',
            expect.any(Object),
            undefined,
            expect.anything(),
            { forceSlug: true, thread: IMPORT_THREAD, vizPreview: null },
        );
        expect(result.warnings).toEqual(
            expect.arrayContaining([
                expect.stringContaining(
                    'Custom chart types cannot be placed in spaces',
                ),
            ]),
        );
    });

    it('append mode: a custom chart type ignores the manifest spaceSlug and warns', async () => {
        const { service, appModel, coderService } = buildService();
        appModel.findApp.mockResolvedValue({
            app_id: EXISTING_APP_UUID,
            project_uuid: PROJECT_UUID,
            space_uuid: null,
            created_by_user_uuid: USER_UUID,
            organization_uuid: PROJECT_ORG_UUID,
            name: 'Test Viz',
            description: 'A test viz',
            slug: EXISTING_APP_SLUG,
            template: 'data_app_viz',
            registry_slug: null,
        });
        appModel.getLatestVersion.mockResolvedValue({ version: 4 });

        const result = await service.importAppCode(makeUser(), PROJECT_UUID, {
            code: makeCode(undefined, {
                template: 'data_app_viz',
                vizSchema: VIZ_SCHEMA,
                spaceSlug: 'sales/q3-reports',
            }),
            targetAppUuid: EXISTING_APP_UUID,
        } as ImportAppCodeRequestBody);

        expect(coderService.getOrCreateSpace).not.toHaveBeenCalled();
        expect(appModel.moveToSpace).not.toHaveBeenCalled();
        expect(result.warnings).toEqual(
            expect.arrayContaining([
                expect.stringContaining(
                    'Custom chart types cannot be placed in spaces',
                ),
            ]),
        );
    });

    describe('the app gate with data apps off', () => {
        const chartTypeCode = () =>
            makeCode(undefined, {
                template: 'data_app_viz',
                vizSchema: VIZ_SCHEMA,
            });

        it('imports a chart type manifest while Chart Studio is available', async () => {
            const { service, appModel } = buildService({
                dataAppsEnabled: false,
            });
            appModel.findApp.mockResolvedValue(undefined);

            await service.importAppCode(makeUser(), PROJECT_UUID, {
                code: chartTypeCode(),
            } as ImportAppCodeRequestBody);

            expect(appModel.createWithVersion).toHaveBeenCalledWith(
                expect.objectContaining({ template: 'data_app_viz' }),
                expect.anything(),
                'pending',
                expect.any(Object),
                undefined,
                expect.anything(),
                expect.anything(),
            );
        });

        it('refuses a chart type manifest when Chart Studio is not available', async () => {
            const { service, appModel } = buildService({
                dataAppsEnabled: false,
                chartStudioAvailable: false,
            });
            appModel.findApp.mockResolvedValue(undefined);

            await expect(
                service.importAppCode(makeUser(), PROJECT_UUID, {
                    code: chartTypeCode(),
                } as ImportAppCodeRequestBody),
            ).rejects.toThrow(
                new ForbiddenError('Chart Studio is not available'),
            );
            expect(appModel.createWithVersion).not.toHaveBeenCalled();
        });

        it('refuses a data app manifest', async () => {
            const { service, appModel } = buildService({
                dataAppsEnabled: false,
            });
            appModel.findApp.mockResolvedValue(undefined);

            await expect(
                service.importAppCode(makeUser(), PROJECT_UUID, {
                    code: makeCode(),
                } as ImportAppCodeRequestBody),
            ).rejects.toThrow(new ForbiddenError('Data apps are not enabled'));
            expect(appModel.createWithVersion).not.toHaveBeenCalled();
        });
    });

    it('refuses a chart type manifest that targets an existing data app while data apps are off', async () => {
        const { service, appModel, schedulerClient } = buildService({
            dataAppsEnabled: false,
        });
        appModel.findAppBySlug.mockResolvedValue({
            ...makeExistingApp(),
            template: null,
        });
        appModel.getLatestVersion.mockResolvedValue({ version: 4 });

        await expect(
            service.importAppCode(makeUser(), PROJECT_UUID, {
                code: makeCode(undefined, {
                    slug: EXISTING_APP_SLUG,
                    template: 'data_app_viz',
                    vizSchema: VIZ_SCHEMA,
                }),
            } as ImportAppCodeRequestBody),
        ).rejects.toThrow(new ForbiddenError('Data apps are not enabled'));

        expect(appModel.createVersion).not.toHaveBeenCalled();
        expect(schedulerClient.appBuildFromSource).not.toHaveBeenCalled();
    });

    it('throws ParameterError when targetAppUuid is given but app is not found', async () => {
        const { service, appModel, schedulerClient } = buildService();

        appModel.findApp.mockResolvedValue(undefined); // not found

        await expect(
            service.importAppCode(makeUser(), PROJECT_UUID, {
                code: makeCode(),
                targetAppUuid: EXISTING_APP_UUID,
            } as ImportAppCodeRequestBody),
        ).rejects.toThrow(ParameterError);

        await expect(
            service.importAppCode(makeUser(), PROJECT_UUID, {
                code: makeCode(),
                targetAppUuid: EXISTING_APP_UUID,
            } as ImportAppCodeRequestBody),
        ).rejects.toThrow(
            `App ${EXISTING_APP_UUID} not found in project ${PROJECT_UUID}`,
        );

        // must not create or enqueue
        expect(appModel.createWithVersion).not.toHaveBeenCalled();
        expect(schedulerClient.appBuildFromSource).not.toHaveBeenCalled();
    });

    it('throws ParameterError when bundle has no src/ files', async () => {
        const { service } = buildService();

        const noSrcCode = makeCode([
            {
                path: 'public/index.html',
                contentBase64: Buffer.from('<html></html>').toString('base64'),
            },
            {
                path: 'dist/bundle.js',
                contentBase64: Buffer.from('console.log(1)').toString('base64'),
            },
        ]);

        await expect(
            service.importAppCode(makeUser(), PROJECT_UUID, {
                code: noSrcCode,
            } as ImportAppCodeRequestBody),
        ).rejects.toThrow(ParameterError);

        await expect(
            service.importAppCode(makeUser(), PROJECT_UUID, {
                code: noSrcCode,
            } as ImportAppCodeRequestBody),
        ).rejects.toThrow('bundle has no src/ files to build');
    });

    it('throws TooManyRequestsError when in-progress build count is at the cap', async () => {
        const { service, appModel, schedulerClient } = buildService();

        appModel.findApp.mockResolvedValue(undefined);
        appModel.countInProgressVersionsForProject.mockResolvedValue(5);

        await expect(
            service.importAppCode(makeUser(), PROJECT_UUID, {
                code: makeCode(),
            } as ImportAppCodeRequestBody),
        ).rejects.toThrow(TooManyRequestsError);

        await expect(
            service.importAppCode(makeUser(), PROJECT_UUID, {
                code: makeCode(),
            } as ImportAppCodeRequestBody),
        ).rejects.toThrow('Too many app builds in progress for this project');

        // must not create a version or enqueue a build
        expect(appModel.createWithVersion).not.toHaveBeenCalled();
        expect(schedulerClient.appBuildFromSource).not.toHaveBeenCalled();
    });

    it('proceeds normally when in-progress build count is zero', async () => {
        const { service, appModel, schedulerClient } = buildService();

        appModel.findApp.mockResolvedValue(undefined);
        appModel.countInProgressVersionsForProject.mockResolvedValue(0);

        const result = await service.importAppCode(makeUser(), PROJECT_UUID, {
            code: makeCode(),
        } as ImportAppCodeRequestBody);

        expect(result.action).toBe('create');
        expect(appModel.createWithVersion).toHaveBeenCalledOnce();
        expect(schedulerClient.appBuildFromSource).toHaveBeenCalledOnce();
    });

    it('append mode: calls updateApp when manifest name and description differ from existing app', async () => {
        const { service, appModel } = buildService();

        const existingApp = {
            app_id: EXISTING_APP_UUID,
            project_uuid: PROJECT_UUID,
            space_uuid: null,
            created_by_user_uuid: USER_UUID,
            organization_uuid: PROJECT_ORG_UUID,
            name: 'Old Name',
            description: 'Old description',
            registry_slug: null,
        };
        appModel.findApp.mockResolvedValue(existingApp);
        appModel.getLatestVersion.mockResolvedValue({ version: 1 });

        const updatedCode = makeCode();
        updatedCode.manifest.name = 'New Name';
        updatedCode.manifest.description = 'New description';

        await service.importAppCode(makeUser(), PROJECT_UUID, {
            code: updatedCode,
            targetAppUuid: EXISTING_APP_UUID,
        } as ImportAppCodeRequestBody);

        expect(appModel.updateApp).toHaveBeenCalledExactlyOnceWith(
            EXISTING_APP_UUID,
            PROJECT_UUID,
            { name: 'New Name', description: 'New description' },
        );
    });

    it('append mode: does not call updateApp when manifest name and description are unchanged', async () => {
        const { service, appModel } = buildService();

        const existingApp = {
            app_id: EXISTING_APP_UUID,
            project_uuid: PROJECT_UUID,
            space_uuid: null,
            created_by_user_uuid: USER_UUID,
            organization_uuid: PROJECT_ORG_UUID,
            name: 'Test App',
            description: 'A test app',
            registry_slug: null,
        };
        appModel.findApp.mockResolvedValue(existingApp);
        appModel.getLatestVersion.mockResolvedValue({ version: 1 });

        await service.importAppCode(makeUser(), PROJECT_UUID, {
            code: makeCode(),
            targetAppUuid: EXISTING_APP_UUID,
        } as ImportAppCodeRequestBody);

        expect(appModel.updateApp).not.toHaveBeenCalled();
    });

    it('create mode: persists the manifest vizSchema for a data_app_viz upload', async () => {
        const { service, appModel } = buildService();

        appModel.findApp.mockResolvedValue(undefined);

        const code = makeCode();
        code.manifest.template = 'data_app_viz';
        code.manifest.vizSchema = VIZ_SCHEMA;
        code.manifest.preview = { rows: [{ category: 'North', value: 42 }] };

        await service.importAppCode(makeUser(), PROJECT_UUID, {
            code,
        } as ImportAppCodeRequestBody);

        expect(appModel.createWithVersion).toHaveBeenCalledWith(
            expect.objectContaining({ template: 'data_app_viz' }),
            { version: 1, prompt: '' },
            'pending',
            expect.any(Object),
            undefined, // no declared dependencies
            VIZ_SCHEMA,
            {
                forceSlug: true,
                thread: IMPORT_THREAD,
                vizPreview: code.manifest.preview,
            },
        );
    });

    it('append mode: persists the manifest vizSchema when the target app is a data_app_viz', async () => {
        const { service, appModel } = buildService();

        const existingApp = {
            app_id: EXISTING_APP_UUID,
            project_uuid: PROJECT_UUID,
            space_uuid: null,
            created_by_user_uuid: USER_UUID,
            organization_uuid: PROJECT_ORG_UUID,
            name: 'Test App',
            description: 'A test app',
            template: 'data_app_viz',
            registry_slug: null,
        };
        appModel.findApp.mockResolvedValue(existingApp);
        appModel.getLatestVersion.mockResolvedValue({ version: 4 });

        const code = makeCode();
        code.manifest.template = 'data_app_viz';
        code.manifest.vizSchema = VIZ_SCHEMA;
        code.manifest.preview = { rows: [{ category: 'North', value: 42 }] };

        await service.importAppCode(makeUser(), PROJECT_UUID, {
            code,
            targetAppUuid: EXISTING_APP_UUID,
        } as ImportAppCodeRequestBody);

        expect(appModel.createVersion).toHaveBeenCalledWith(
            EXISTING_APP_UUID,
            { version: 5, prompt: '' },
            'pending',
            USER_UUID,
            expect.any(Object),
            undefined, // no declared dependencies
            VIZ_SCHEMA,
            { vizPreview: code.manifest.preview },
        );
    });

    it('rejects preview data that does not match the declared schema before creating a version', async () => {
        const { service, appModel, schedulerClient } = buildService();
        const code = makeCode(undefined, {
            template: 'data_app_viz',
            vizSchema: VIZ_SCHEMA,
            preview: { rows: [{ typo: 42 }] },
        });
        await expect(
            service.importAppCode(makeUser(), PROJECT_UUID, { code }),
        ).rejects.toThrow('Invalid preview');
        expect(appModel.createWithVersion).not.toHaveBeenCalled();
        expect(schedulerClient.appBuildFromSource).not.toHaveBeenCalled();
    });

    it('throws ParameterError when the manifest vizSchema is invalid', async () => {
        const { service, appModel, schedulerClient } = buildService();

        appModel.findApp.mockResolvedValue(undefined);

        const code = makeCode();
        code.manifest.template = 'data_app_viz';
        code.manifest.vizSchema = {
            // empty field name violates the schema contract
            fields: [
                { name: '', label: 'X', type: 'dimension', required: true },
            ],
            configOptions: [],
        } as never;

        await expect(
            service.importAppCode(makeUser(), PROJECT_UUID, {
                code,
            } as ImportAppCodeRequestBody),
        ).rejects.toThrow(ParameterError);

        await expect(
            service.importAppCode(makeUser(), PROJECT_UUID, {
                code,
            } as ImportAppCodeRequestBody),
        ).rejects.toThrow('vizSchema');

        // must not create or enqueue
        expect(appModel.createWithVersion).not.toHaveBeenCalled();
        expect(schedulerClient.appBuildFromSource).not.toHaveBeenCalled();
    });

    it('ignores a manifest vizSchema when the upload is not a data_app_viz', async () => {
        const { service, appModel } = buildService();

        appModel.findApp.mockResolvedValue(undefined);

        const code = makeCode();
        code.manifest.vizSchema = VIZ_SCHEMA; // template stays null

        await service.importAppCode(makeUser(), PROJECT_UUID, {
            code,
        } as ImportAppCodeRequestBody);

        expect(appModel.createWithVersion).toHaveBeenCalledWith(
            expect.objectContaining({ template: null }),
            { version: 1, prompt: '' },
            'pending',
            expect.any(Object),
            undefined, // no declared dependencies
            undefined, // vizSchema not persisted for non-viz apps
            { forceSlug: true, thread: IMPORT_THREAD, vizPreview: null },
        );
    });

    it('create mode: persists a valid manifest icon for a data_app_viz upload', async () => {
        const { service, appModel } = buildService();

        appModel.findApp.mockResolvedValue(undefined);

        const code = makeCode();
        code.manifest.template = 'data_app_viz';
        code.manifest.icon = 'chart-sankey';

        await service.importAppCode(makeUser(), PROJECT_UUID, {
            code,
        } as ImportAppCodeRequestBody);

        expect(appModel.createWithVersion).toHaveBeenCalledWith(
            expect.objectContaining({ icon: 'chart-sankey' }),
            { version: 1, prompt: '' },
            'pending',
            expect.any(Object),
            undefined, // no declared dependencies
            undefined, // no vizSchema in the manifest
            { forceSlug: true, thread: IMPORT_THREAD, vizPreview: null },
        );
    });

    it('create mode: ignores a manifest icon when the upload is not a data_app_viz', async () => {
        const { service, appModel } = buildService();

        appModel.findApp.mockResolvedValue(undefined);

        const code = makeCode();
        code.manifest.icon = 'chart-sankey'; // template stays null

        await service.importAppCode(makeUser(), PROJECT_UUID, {
            code,
        } as ImportAppCodeRequestBody);

        const [appArg] = appModel.createWithVersion.mock.calls[0];
        expect(appArg).not.toHaveProperty('icon');
    });

    it('create mode: throws ParameterError when the manifest icon is off the curated list', async () => {
        const { service, appModel, schedulerClient } = buildService();

        appModel.findApp.mockResolvedValue(undefined);

        const code = makeCode();
        code.manifest.template = 'data_app_viz';
        code.manifest.icon = 'not-a-real-icon' as never;

        const importPromise = service.importAppCode(makeUser(), PROJECT_UUID, {
            code,
        } as ImportAppCodeRequestBody);

        await expect(importPromise).rejects.toThrow(ParameterError);
        await expect(importPromise).rejects.toThrow(
            'Invalid icon in the app manifest. Use one of the curated chart type icons, or null to clear it.',
        );

        // must not create or enqueue
        expect(appModel.createWithVersion).not.toHaveBeenCalled();
        expect(schedulerClient.appBuildFromSource).not.toHaveBeenCalled();
    });

    it('append mode: persists a valid manifest icon when the target app is a data_app_viz', async () => {
        const { service, appModel } = buildService();

        const existingApp = {
            app_id: EXISTING_APP_UUID,
            project_uuid: PROJECT_UUID,
            space_uuid: null,
            created_by_user_uuid: USER_UUID,
            organization_uuid: PROJECT_ORG_UUID,
            name: 'Test App',
            description: 'A test app',
            template: 'data_app_viz',
            icon: null,
            registry_slug: null,
        };
        appModel.findApp.mockResolvedValue(existingApp);
        appModel.getLatestVersion.mockResolvedValue({ version: 1 });

        const code = makeCode();
        code.manifest.template = 'data_app_viz';
        code.manifest.icon = 'chart-sankey';

        await service.importAppCode(makeUser(), PROJECT_UUID, {
            code,
            targetAppUuid: EXISTING_APP_UUID,
        } as ImportAppCodeRequestBody);

        expect(appModel.updateApp).toHaveBeenCalledExactlyOnceWith(
            EXISTING_APP_UUID,
            PROJECT_UUID,
            { icon: 'chart-sankey' },
        );
    });

    it('append mode: clears the icon when the manifest icon is null', async () => {
        const { service, appModel } = buildService();

        const existingApp = {
            app_id: EXISTING_APP_UUID,
            project_uuid: PROJECT_UUID,
            space_uuid: null,
            created_by_user_uuid: USER_UUID,
            organization_uuid: PROJECT_ORG_UUID,
            name: 'Test App',
            description: 'A test app',
            template: 'data_app_viz',
            icon: 'chart-sankey',
            registry_slug: null,
        };
        appModel.findApp.mockResolvedValue(existingApp);
        appModel.getLatestVersion.mockResolvedValue({ version: 1 });

        const code = makeCode();
        code.manifest.template = 'data_app_viz';
        code.manifest.icon = null;

        await service.importAppCode(makeUser(), PROJECT_UUID, {
            code,
            targetAppUuid: EXISTING_APP_UUID,
        } as ImportAppCodeRequestBody);

        expect(appModel.updateApp).toHaveBeenCalledExactlyOnceWith(
            EXISTING_APP_UUID,
            PROJECT_UUID,
            { icon: null },
        );
    });

    it('append mode: throws ParameterError when the manifest icon is off the curated list', async () => {
        const { service, appModel } = buildService();

        const existingApp = {
            app_id: EXISTING_APP_UUID,
            project_uuid: PROJECT_UUID,
            space_uuid: null,
            created_by_user_uuid: USER_UUID,
            organization_uuid: PROJECT_ORG_UUID,
            name: 'Test App',
            description: 'A test app',
            template: 'data_app_viz',
            icon: null,
            registry_slug: null,
        };
        appModel.findApp.mockResolvedValue(existingApp);
        appModel.getLatestVersion.mockResolvedValue({ version: 1 });

        const code = makeCode();
        code.manifest.template = 'data_app_viz';
        code.manifest.icon = 'not-a-real-icon' as never;

        await expect(
            service.importAppCode(makeUser(), PROJECT_UUID, {
                code,
                targetAppUuid: EXISTING_APP_UUID,
            } as ImportAppCodeRequestBody),
        ).rejects.toThrow(ParameterError);

        expect(appModel.updateApp).not.toHaveBeenCalled();
        expect(appModel.createVersion).not.toHaveBeenCalled();
    });

    it('append mode: ignores a manifest icon when the target app is not a data_app_viz', async () => {
        const { service, appModel } = buildService();

        const existingApp = {
            app_id: EXISTING_APP_UUID,
            project_uuid: PROJECT_UUID,
            space_uuid: null,
            created_by_user_uuid: USER_UUID,
            organization_uuid: PROJECT_ORG_UUID,
            name: 'Test App',
            description: 'A test app',
            registry_slug: null,
        };
        appModel.findApp.mockResolvedValue(existingApp);
        appModel.getLatestVersion.mockResolvedValue({ version: 1 });

        const code = makeCode();
        code.manifest.icon = 'not-a-real-icon' as never; // template stays null

        await service.importAppCode(makeUser(), PROJECT_UUID, {
            code,
            targetAppUuid: EXISTING_APP_UUID,
        } as ImportAppCodeRequestBody);

        // No name/description change and icon is ignored (not a chart type)
        expect(appModel.updateApp).not.toHaveBeenCalled();
    });

    it('rejects custom deps when the org setting is off', async () => {
        const { service, appModel, analytics, organizationSettingsModel } =
            buildService({
                customDependenciesOrgEnabled: false,
            });

        appModel.findApp.mockResolvedValue(undefined);

        await expect(
            service.importAppCode(makeUser(), PROJECT_UUID, {
                code: {
                    ...makeCode(),
                    dependencies: makeDeps({ 'deck.gl': '9.3.5' }),
                },
            } as ImportAppCodeRequestBody),
        ).rejects.toThrow('not enabled for your organization');

        // Read from the project's organization, not the user session's.
        expect(organizationSettingsModel.get).toHaveBeenCalledWith(
            PROJECT_ORG_UUID,
        );
        expect(analytics.track).toHaveBeenCalledWith({
            event: 'data_app.upload_rejected',
            userId: USER_UUID,
            properties: expect.objectContaining({
                reason: 'custom_dependencies_disabled_org',
                customDependencies: [{ name: 'deck.gl', version: '9.3.5' }],
            }),
        });
    });

    it('rejects custom deps for a user without manage:DataAppDependency (non-admin)', async () => {
        const { service, appModel, analytics } = buildService({
            customDependenciesOrgEnabled: true,
            canManageDataAppDependencies: false,
        });

        appModel.findApp.mockResolvedValue(undefined);

        await expect(
            service.importAppCode(makeUser(), PROJECT_UUID, {
                code: {
                    ...makeCode(),
                    dependencies: makeDeps({ 'deck.gl': '9.3.5' }),
                },
            } as ImportAppCodeRequestBody),
        ).rejects.toThrow(ForbiddenError);

        expect(analytics.track).toHaveBeenCalledWith({
            event: 'data_app.upload_rejected',
            userId: USER_UUID,
            properties: expect.objectContaining({
                reason: 'insufficient_permissions',
                customDependencies: [{ name: 'deck.gl', version: '9.3.5' }],
            }),
        });
    });

    it('allows a template-only upload for a non-admin (no dep permission needed)', async () => {
        const { service, appModel, schedulerClient } = buildService({
            canManageDataAppDependencies: false,
        });

        appModel.findApp.mockResolvedValue(undefined);

        // No custom deps → the dependency role gate is never reached.
        const result = await service.importAppCode(makeUser(), PROJECT_UUID, {
            code: { ...makeCode(), dependencies: makeDeps() },
        } as ImportAppCodeRequestBody);

        expect(result.action).toBe('create');
        expect(schedulerClient.appBuildFromSource).toHaveBeenCalledOnce();
    });

    it('accepts custom deps when the org setting allows them', async () => {
        const { service, appModel, schedulerClient, analytics } = buildService({
            customDependenciesOrgEnabled: true,
        });

        appModel.findApp.mockResolvedValue(undefined);

        const result = await service.importAppCode(makeUser(), PROJECT_UUID, {
            code: {
                ...makeCode(),
                dependencies: makeDeps({ 'deck.gl': '9.3.5' }),
            },
        } as ImportAppCodeRequestBody);

        expect(result.action).toBe('create');
        expect(schedulerClient.appBuildFromSource).toHaveBeenCalledOnce();

        expect(analytics.track).toHaveBeenCalledWith({
            event: 'data_app.uploaded',
            userId: USER_UUID,
            properties: expect.objectContaining({
                hasCustomDependencies: true,
                customDependencyCount: 1,
                customDependencies: [{ name: 'deck.gl', version: '9.3.5' }],
                lockfileHash: expect.any(String),
            }),
        });
    });

    it('does not read the org setting for a template-only upload', async () => {
        const { service, appModel, organizationSettingsModel } = buildService({
            customDependenciesOrgEnabled: false,
        });

        appModel.findApp.mockResolvedValue(undefined);

        const result = await service.importAppCode(makeUser(), PROJECT_UUID, {
            code: { ...makeCode(), dependencies: makeDeps() },
        } as ImportAppCodeRequestBody);

        expect(result.action).toBe('create');
        expect(organizationSettingsModel.get).not.toHaveBeenCalled();
    });

    it('stores server-owned build dependencies instead of uploaded devDependencies', async () => {
        const { service, appModel } = buildService({
            customDependenciesOrgEnabled: true,
        });

        appModel.findApp.mockResolvedValue(undefined);

        await service.importAppCode(makeUser(), PROJECT_UUID, {
            code: {
                ...makeCode(),
                dependencies: makeDeps(
                    { 'deck.gl': '9.3.5' },
                    {
                        packageJsonOverrides: {
                            devDependencies: { vite: '1.0.0' },
                            packageManager: 'npm@1.0.0',
                        },
                    },
                ),
            },
        } as ImportAppCodeRequestBody);

        const packageUpload = s3SendSpy.mock.calls
            .map(([command]) => command)
            .find(
                (command) =>
                    command instanceof PutObjectCommand &&
                    command.input.Key?.endsWith('/deps/package.json'),
            );
        if (!(packageUpload instanceof PutObjectCommand)) {
            throw new Error('Expected package.json upload');
        }

        expect(JSON.parse(String(packageUpload.input.Body))).toEqual({
            dependencies: {
                ...TEMPLATE_DEPENDENCIES,
                '@lightdash/query-sdk': '0.999.0',
                'deck.gl': '9.3.5',
            },
            devDependencies: TEMPLATE_DEV_DEPENDENCIES,
            scripts: TEMPLATE_SCRIPTS,
        });
    });

    it('create mode: source.tar contains only src/ entries when bundle has mixed files', async () => {
        const { service, appModel } = buildService();

        appModel.findApp.mockResolvedValue(undefined);

        const mixedCode = makeCode([
            {
                path: 'src/App.jsx',
                contentBase64: Buffer.from('// app').toString('base64'),
            },
            {
                path: 'vite.config.js',
                contentBase64: Buffer.from('// vite').toString('base64'),
            },
            {
                path: '.lightdash/context/semantic-layer.yml',
                contentBase64: Buffer.from('# context').toString('base64'),
            },
        ]);

        await service.importAppCode(makeUser(), PROJECT_UUID, {
            code: mixedCode,
        } as ImportAppCodeRequestBody);

        const putArg = s3SendSpy.mock.calls[0][0];
        const tarBuffer = putArg.input.Body as Buffer;

        const entryNames = await new Promise<string[]>((resolve, reject) => {
            const names: string[] = [];
            const extractor = tarExtract();
            extractor.on('entry', (header, stream, next) => {
                names.push(header.name);
                stream.resume();
                stream.on('end', next);
            });
            extractor.on('finish', () => resolve(names));
            extractor.on('error', reject);
            extractor.end(tarBuffer);
        });

        expect(entryNames).toEqual(['src/App.jsx']);
    });
});

describe('AppGenerateService.getVersionDataReferences', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('refreshes legacy ready-version provenance from its stored source', async () => {
        const { service, appModel } = buildService();
        appModel.getVersion.mockResolvedValue({
            status: 'ready',
            data_references: { references: [], parseErrors: [], stats: {} },
        });
        const sourceTar = await makeSingleSourceTar(`
            import { query } from '@lightdash/query-sdk';
            query('orders').tableCalculations([
                { name: 'total', displayName: 'Total', sql: 'SUM(1)' },
            ]);
        `);
        s3SendSpy.mockResolvedValue({ Body: Readable.from([sourceTar]) });

        const result = await service.getVersionDataReferences(NEW_APP_UUID, 2);

        expect(result).toEqual(
            expect.objectContaining({
                extractorVersion: DATA_REFERENCE_EXTRACTOR_VERSION,
                references: [
                    expect.objectContaining({
                        explore: 'orders',
                        customSql: expect.objectContaining({
                            tableCalculations: ['SUM(1)'],
                        }),
                    }),
                ],
            }),
        );
        expect(appModel.updateVersionDataReferences).toHaveBeenCalledWith(
            NEW_APP_UUID,
            2,
            result,
        );
    });

    it('does not expose provenance from a non-ready version', async () => {
        const { service, appModel } = buildService();
        appModel.getVersion.mockResolvedValue({
            status: 'failed',
            data_references: null,
        });

        await expect(
            service.getVersionDataReferences(NEW_APP_UUID, 2),
        ).resolves.toBeNull();
        expect(s3SendSpy).not.toHaveBeenCalled();
    });

    it('fails closed when legacy provenance cannot be refreshed', async () => {
        const { service, appModel } = buildService();
        appModel.getVersion.mockResolvedValue({
            status: 'ready',
            data_references: null,
        });
        s3SendSpy.mockRejectedValue(new Error('source unavailable'));

        await expect(
            service.getVersionDataReferences(NEW_APP_UUID, 2),
        ).resolves.toBeNull();
        expect(appModel.updateVersionDataReferences).not.toHaveBeenCalled();
    });

    it('deduplicates concurrent legacy provenance refreshes', async () => {
        const { service, appModel } = buildService();
        appModel.getVersion.mockResolvedValue({
            status: 'ready',
            data_references: null,
        });
        const sourceTar = await makeSingleSourceTar(`
            import { query } from '@lightdash/query-sdk';
            query('orders').tableCalculations([
                { name: 'total', displayName: 'Total', sql: 'SUM(1)' },
            ]);
        `);
        s3SendSpy.mockResolvedValue({ Body: Readable.from([sourceTar]) });

        const [first, second] = await Promise.all([
            service.getVersionDataReferences(NEW_APP_UUID, 2),
            service.getVersionDataReferences(NEW_APP_UUID, 2),
        ]);

        expect(first).toEqual(second);
        expect(s3SendSpy).toHaveBeenCalledTimes(1);
    });

    it.each([
        [
            'detects AI-analysis usage in the refreshed source',
            `
                import { useInsights } from '@lightdash/query-sdk';
                export const Page = () => { useInsights(); return null; };
            `,
            true,
        ],
        [
            'reports no AI-analysis usage for a plain app',
            `
                import { query } from '@lightdash/query-sdk';
                query('orders').dimensions(['order_date']);
            `,
            false,
        ],
    ])('%s', async (_name, source, expected) => {
        const { service, appModel } = buildService();
        appModel.getVersion.mockResolvedValue({
            status: 'ready',
            data_references: null,
        });
        const sourceTar = await makeSingleSourceTar(source);
        s3SendSpy.mockResolvedValue({ Body: Readable.from([sourceTar]) });

        const result = await service.getVersionDataReferences(NEW_APP_UUID, 2);

        expect(result?.usesAiAnalysis).toBe(expected);
        expect(appModel.updateVersionDataReferences).toHaveBeenCalledWith(
            NEW_APP_UUID,
            2,
            expect.objectContaining({ usesAiAnalysis: expected }),
        );
    });
});

describe('AppGenerateService.getCustomSqlProvenance', () => {
    const organizationUuid = PROJECT_ORG_UUID;
    const account = {
        isRegisteredUser: () => true,
        user: { id: USER_UUID },
    } as never;

    const previewToken = (userUuid = USER_UUID) =>
        mintPreviewToken(
            {
                active: 'test-lightdash-secret',
                fallbacks: [],
                all: ['test-lightdash-secret'],
            },
            NEW_APP_UUID,
            2,
            userUuid,
            organizationUuid,
            PROJECT_UUID,
        );
    const emptyProvenance = {
        tableCalculations: new Set<string>(),
        customDimensions: new Set<string>(),
        additionalMetrics: new Set<string>(),
    };

    it('returns exact SQL from the signed, viewable app version', async () => {
        const { service, appModel } = buildService();
        appModel.findApp.mockResolvedValue({
            app_id: NEW_APP_UUID,
            project_uuid: PROJECT_UUID,
            organization_uuid: organizationUuid,
            space_uuid: 'space-uuid',
            created_by_user_uuid: 'author-uuid',
        });
        appModel.getVersion.mockResolvedValue({
            status: 'ready',
            data_references: {
                extractorVersion: DATA_REFERENCE_EXTRACTOR_VERSION,
                references: [
                    {
                        kind: 'query',
                        explore: 'orders',
                        customSql: {
                            tableCalculations: ['SUM(1)'],
                            customDimensions: [
                                { table: 'orders', sql: 'UPPER(${name})' },
                            ],
                            additionalMetrics: [
                                { table: 'orders', sql: 'SUM(${amount})' },
                            ],
                        },
                    },
                ],
                parseErrors: [],
                stats: {},
            },
        });

        await expect(
            ExecutionContext.run(async () => {
                const result = await service.getCustomSqlProvenance({
                    account,
                    projectUuid: PROJECT_UUID,
                    organizationUuid,
                    exploreName: 'orders',
                    previewToken: previewToken(),
                });
                expect(getQueryRequestContext()).toMatchObject({
                    app_uuid: NEW_APP_UUID,
                    app_version: 2,
                });
                return result;
            }, {}),
        ).resolves.toEqual({
            tableCalculations: new Set(['SUM(1)']),
            customDimensions: new Set([
                getCustomSqlFieldKey({
                    table: 'orders',
                    sql: 'UPPER(${name})',
                }),
            ]),
            additionalMetrics: new Set([
                getCustomSqlFieldKey({
                    table: 'orders',
                    sql: 'SUM(${amount})',
                }),
            ]),
        });
        expect(appModel.getVersion).toHaveBeenCalledWith(NEW_APP_UUID, 2);
    });

    it('fails closed after the signed capability expires', async () => {
        vi.useFakeTimers();
        try {
            const now = new Date('2026-08-11T08:00:00Z');
            vi.setSystemTime(now);
            const token = previewToken();
            vi.setSystemTime(
                new Date(
                    now.getTime() +
                        (LIGHTDASH_APP_PREVIEW_TOKEN_MAX_AGE_SECONDS + 1) *
                            1_000,
                ),
            );
            const { service, appModel } = buildService();

            await expect(
                service.getCustomSqlProvenance({
                    account,
                    projectUuid: PROJECT_UUID,
                    organizationUuid,
                    exploreName: 'orders',
                    previewToken: token,
                }),
            ).resolves.toEqual(emptyProvenance);
            expect(appModel.findApp).not.toHaveBeenCalled();
        } finally {
            vi.useRealTimers();
        }
    });

    it('does not expose SQL from a non-ready version', async () => {
        const { service, appModel } = buildService();
        appModel.findApp.mockResolvedValue({
            app_id: NEW_APP_UUID,
            project_uuid: PROJECT_UUID,
            organization_uuid: organizationUuid,
            space_uuid: 'space-uuid',
            created_by_user_uuid: 'author-uuid',
        });
        appModel.getVersion.mockResolvedValue({
            status: 'failed',
            data_references: null,
        });

        await expect(
            service.getCustomSqlProvenance({
                account,
                projectUuid: PROJECT_UUID,
                organizationUuid,
                exploreName: 'orders',
                previewToken: previewToken(),
            }),
        ).resolves.toEqual(emptyProvenance);
    });

    it('does not expose SQL from another explore', async () => {
        const { service, appModel } = buildService();
        appModel.findApp.mockResolvedValue({
            app_id: NEW_APP_UUID,
            project_uuid: PROJECT_UUID,
            organization_uuid: organizationUuid,
            space_uuid: 'space-uuid',
            created_by_user_uuid: 'author-uuid',
        });
        appModel.getVersion.mockResolvedValue({
            status: 'ready',
            data_references: {
                extractorVersion: DATA_REFERENCE_EXTRACTOR_VERSION,
                references: [
                    {
                        kind: 'query',
                        explore: 'orders',
                        customSql: {
                            tableCalculations: ['SUM(1)'],
                            customDimensions: [],
                            additionalMetrics: [],
                        },
                    },
                ],
                parseErrors: [],
                stats: {},
            },
        });

        await expect(
            service.getCustomSqlProvenance({
                account,
                projectUuid: PROJECT_UUID,
                organizationUuid,
                exploreName: 'customers',
                previewToken: previewToken(),
            }),
        ).resolves.toEqual(emptyProvenance);
    });

    it('rejects a token minted for another user before loading the app', async () => {
        const { service, appModel } = buildService();

        await expect(
            service.getCustomSqlProvenance({
                account,
                projectUuid: PROJECT_UUID,
                organizationUuid,
                exploreName: 'orders',
                previewToken: previewToken('another-user'),
            }),
        ).resolves.toEqual({
            ...emptyProvenance,
        });
        expect(appModel.findApp).not.toHaveBeenCalled();
    });

    it.each([
        {
            name: 'project',
            organizationUuid,
            projectUuid: 'another-project',
        },
        {
            name: 'organization',
            organizationUuid: 'another-organization',
            projectUuid: PROJECT_UUID,
        },
    ])('rejects a token minted for another $name', async (tokenScope) => {
        const { service, appModel } = buildService();
        const token = mintPreviewToken(
            {
                active: 'test-lightdash-secret',
                fallbacks: [],
                all: ['test-lightdash-secret'],
            },
            NEW_APP_UUID,
            2,
            USER_UUID,
            tokenScope.organizationUuid,
            tokenScope.projectUuid,
        );

        await expect(
            service.getCustomSqlProvenance({
                account,
                projectUuid: PROJECT_UUID,
                organizationUuid,
                exploreName: 'orders',
                previewToken: token,
            }),
        ).resolves.toEqual({
            tableCalculations: new Set(),
            customDimensions: new Set(),
            additionalMetrics: new Set(),
        });
        expect(appModel.findApp).not.toHaveBeenCalled();
    });

    it('does not expose SQL when the caller cannot view the app', async () => {
        const { service, appModel } = buildService();
        appModel.findApp.mockResolvedValue({
            app_id: NEW_APP_UUID,
            project_uuid: PROJECT_UUID,
            organization_uuid: organizationUuid,
            space_uuid: 'space-uuid',
            created_by_user_uuid: 'author-uuid',
        });
        vi.mocked(
            (
                service as unknown as {
                    createAuditedAbility: () => {
                        can: () => boolean;
                        cannot: () => boolean;
                    };
                }
            ).createAuditedAbility,
        ).mockReturnValue({
            can: () => false,
            cannot: () => true,
        });

        await expect(
            service.getCustomSqlProvenance({
                account,
                projectUuid: PROJECT_UUID,
                organizationUuid,
                exploreName: 'orders',
                previewToken: previewToken(),
            }),
        ).resolves.toEqual({
            tableCalculations: new Set(),
            customDimensions: new Set(),
            additionalMetrics: new Set(),
        });
        expect(appModel.getVersion).not.toHaveBeenCalled();
    });
});

describe('AppGenerateService generated source references', () => {
    const makeTar = (path: string, content: string) =>
        new Promise<Buffer>((resolve, reject) => {
            const packer = tarPack();
            const chunks: Buffer[] = [];
            packer.on('data', (chunk: Buffer) => chunks.push(chunk));
            packer.on('end', () => resolve(Buffer.concat(chunks)));
            packer.on('error', reject);
            packer.entry({ name: path }, content, (error) => {
                if (error) reject(error);
                else packer.finalize();
            });
        });

    beforeEach(() => {
        vi.clearAllMocks();
        s3SendSpy.mockResolvedValue({});
    });

    it('persists references from the source archive during deployment', async () => {
        const { service, appModel } = buildService();
        const distTar = await makeTar('dist/index.html', '<html></html>');
        const sourceTar = await makeTar(
            'src/App.tsx',
            `import { savedChart } from '@lightdash/query-sdk';
             savedChart('chart-uuid');`,
        );

        await (
            service as unknown as {
                uploadToS3: (
                    client: unknown,
                    bucket: string,
                    appUuid: string,
                    version: number,
                    dist: Buffer,
                    source: Buffer,
                ) => Promise<number>;
            }
        ).uploadToS3(
            { send: s3SendSpy },
            'test-bucket',
            NEW_APP_UUID,
            2,
            distTar,
            sourceTar,
        );

        expect(appModel.updateVersionDataReferences).toHaveBeenCalledWith(
            NEW_APP_UUID,
            2,
            expect.objectContaining({
                references: [
                    expect.objectContaining({
                        kind: 'savedChart',
                        chartUuid: 'chart-uuid',
                    }),
                ],
            }),
        );
    });

    it('does not fail deployment when reference persistence fails', async () => {
        const { service, appModel } = buildService();
        appModel.updateVersionDataReferences.mockRejectedValue(
            new Error('database unavailable'),
        );

        const distTar = await makeTar('dist/index.html', '<html></html>');
        const sourceTar = await makeTar('src/App.tsx', 'export default null;');
        const upload = (
            service as unknown as {
                uploadToS3: (
                    client: unknown,
                    bucket: string,
                    appUuid: string,
                    version: number,
                    dist: Buffer,
                    source: Buffer,
                ) => Promise<number>;
            }
        ).uploadToS3(
            { send: s3SendSpy },
            'test-bucket',
            NEW_APP_UUID,
            2,
            distTar,
            sourceTar,
        );

        await expect(upload).resolves.toEqual(expect.any(Number));
    });
});

describe('AppGenerateService.importAppCode unchanged skip', () => {
    const existingApp = {
        app_id: EXISTING_APP_UUID,
        project_uuid: PROJECT_UUID,
        space_uuid: null,
        created_by_user_uuid: USER_UUID,
        organization_uuid: PROJECT_ORG_UUID,
        name: 'Test App',
        description: 'A test app',
        slug: EXISTING_APP_SLUG,
        template: null,
        registry_slug: null,
    };
    const readyVersion = {
        version: 4,
        status: 'ready',
        dependencies: null,
        viz_schema: null,
    };

    const makeSourceTar = (files: { path: string; content: string }[]) =>
        new Promise<Buffer>((resolve, reject) => {
            const packer = tarPack();
            const chunks: Buffer[] = [];
            packer.on('data', (chunk: Buffer) => chunks.push(chunk));
            packer.on('end', () => resolve(Buffer.concat(chunks)));
            packer.on('error', reject);
            files.forEach((file) =>
                packer.entry({ name: file.path }, file.content),
            );
            packer.finalize();
        });

    // The tar equivalent of makeCode()'s default src files
    const makeMatchingSourceTar = () =>
        makeSourceTar([
            { path: 'src/index.tsx', content: 'hello' },
            { path: 'src/App.tsx', content: 'world' },
        ]);

    const mockStoredSourceTar = (tarBuffer: Buffer) => {
        s3SendSpy.mockImplementation(async (command: unknown) =>
            command instanceof GetObjectCommand
                ? { Body: Readable.from([tarBuffer]) }
                : {},
        );
    };

    beforeEach(() => {
        vi.clearAllMocks();
        s3SendSpy.mockResolvedValue({});
    });

    it('skips the version and build for an identical bundle, even at the build cap', async () => {
        const { service, appModel, schedulerClient, analytics } =
            buildService();
        appModel.findApp.mockResolvedValue(existingApp);
        appModel.getLatestVersion.mockResolvedValue(readyVersion);
        appModel.countInProgressVersionsForProject.mockResolvedValue(5);
        mockStoredSourceTar(await makeMatchingSourceTar());

        const result = await service.importAppCode(makeUser(), PROJECT_UUID, {
            code: makeCode(),
            targetAppUuid: EXISTING_APP_UUID,
        } as ImportAppCodeRequestBody);

        expect(result).toEqual({
            appUuid: EXISTING_APP_UUID,
            version: 4,
            action: 'unchanged',
            slug: EXISTING_APP_SLUG,
            warnings: [],
        });
        expect(appModel.createVersion).not.toHaveBeenCalled();
        expect(schedulerClient.appBuildFromSource).not.toHaveBeenCalled();
        // The cap is never consulted, so unchanged uploads cannot 429
        expect(
            appModel.countInProgressVersionsForProject,
        ).not.toHaveBeenCalled();
        expect(analytics.track).toHaveBeenCalledWith(
            expect.objectContaining({
                event: 'data_app.uploaded',
                properties: expect.objectContaining({
                    action: 'unchanged',
                    version: 4,
                }),
            }),
        );
    });

    it('creates a new version when only preview data changes', async () => {
        const { service, appModel } = buildService();
        appModel.findApp.mockResolvedValue({
            ...existingApp,
            template: 'data_app_viz',
        });
        appModel.getLatestVersion.mockResolvedValue({
            ...readyVersion,
            viz_schema: VIZ_SCHEMA,
            viz_preview: { rows: [{ category: 'North', value: 10 }] },
        });
        mockStoredSourceTar(await makeMatchingSourceTar());
        const preview = { rows: [{ category: 'North', value: 42 }] };
        const result = await service.importAppCode(makeUser(), PROJECT_UUID, {
            code: makeCode(undefined, {
                template: 'data_app_viz',
                vizSchema: VIZ_SCHEMA,
                preview,
            }),
            targetAppUuid: EXISTING_APP_UUID,
        });
        expect(result.action).toBe('append');
        expect(appModel.createVersion.mock.calls[0][7]).toEqual({
            vizPreview: preview,
        });
    });

    it('skips when an identical build is already in flight', async () => {
        const { service, appModel, schedulerClient } = buildService();
        appModel.findApp.mockResolvedValue(existingApp);
        appModel.getLatestVersion.mockResolvedValue({
            ...readyVersion,
            status: 'building',
        });
        mockStoredSourceTar(await makeMatchingSourceTar());

        const result = await service.importAppCode(makeUser(), PROJECT_UUID, {
            code: makeCode(),
            targetAppUuid: EXISTING_APP_UUID,
        } as ImportAppCodeRequestBody);

        expect(result.action).toBe('unchanged');
        expect(appModel.createVersion).not.toHaveBeenCalled();
        expect(schedulerClient.appBuildFromSource).not.toHaveBeenCalled();
    });

    it('rebuilds when a src file differs', async () => {
        const { service, appModel, schedulerClient } = buildService();
        appModel.findApp.mockResolvedValue(existingApp);
        appModel.getLatestVersion.mockResolvedValue(readyVersion);
        mockStoredSourceTar(
            await makeSourceTar([
                { path: 'src/index.tsx', content: 'hello' },
                { path: 'src/App.tsx', content: 'changed content' },
            ]),
        );

        const result = await service.importAppCode(makeUser(), PROJECT_UUID, {
            code: makeCode(),
            targetAppUuid: EXISTING_APP_UUID,
        } as ImportAppCodeRequestBody);

        expect(result.action).toBe('append');
        expect(result.version).toBe(5);
        expect(appModel.createVersion).toHaveBeenCalledOnce();
        expect(schedulerClient.appBuildFromSource).toHaveBeenCalledOnce();
    });

    it('rebuilds identical source when the latest version errored', async () => {
        const { service, appModel, schedulerClient } = buildService();
        appModel.findApp.mockResolvedValue(existingApp);
        appModel.getLatestVersion.mockResolvedValue({
            ...readyVersion,
            status: 'error',
        });
        mockStoredSourceTar(await makeMatchingSourceTar());

        const result = await service.importAppCode(makeUser(), PROJECT_UUID, {
            code: makeCode(),
            targetAppUuid: EXISTING_APP_UUID,
        } as ImportAppCodeRequestBody);

        expect(result.action).toBe('append');
        expect(result.version).toBe(5);
        expect(schedulerClient.appBuildFromSource).toHaveBeenCalledOnce();
    });

    it('force rebuilds an identical bundle', async () => {
        const { service, appModel, schedulerClient } = buildService();
        appModel.findApp.mockResolvedValue(existingApp);
        appModel.getLatestVersion.mockResolvedValue(readyVersion);
        mockStoredSourceTar(await makeMatchingSourceTar());

        const result = await service.importAppCode(makeUser(), PROJECT_UUID, {
            code: makeCode(),
            targetAppUuid: EXISTING_APP_UUID,
            force: true,
        } as ImportAppCodeRequestBody);

        expect(result.action).toBe('append');
        expect(result.version).toBe(5);
        expect(schedulerClient.appBuildFromSource).toHaveBeenCalledOnce();
    });

    it('rebuilds when the stored version declared custom dependencies but the upload has none', async () => {
        const { service, appModel, schedulerClient } = buildService();
        appModel.findApp.mockResolvedValue(existingApp);
        appModel.getLatestVersion.mockResolvedValue({
            ...readyVersion,
            dependencies: {
                custom: [{ name: 'left-pad', version: '^1.3.0' }],
                lockfileHash: 'abc123',
            },
        });
        mockStoredSourceTar(await makeMatchingSourceTar());

        const result = await service.importAppCode(makeUser(), PROJECT_UUID, {
            code: makeCode(),
            targetAppUuid: EXISTING_APP_UUID,
        } as ImportAppCodeRequestBody);

        expect(result.action).toBe('append');
        expect(schedulerClient.appBuildFromSource).toHaveBeenCalledOnce();
    });

    it('applies manifest name/description changes on an unchanged upload', async () => {
        const { service, appModel, schedulerClient } = buildService();
        appModel.findApp.mockResolvedValue(existingApp);
        appModel.getLatestVersion.mockResolvedValue(readyVersion);
        mockStoredSourceTar(await makeMatchingSourceTar());

        const result = await service.importAppCode(makeUser(), PROJECT_UUID, {
            code: makeCode(undefined, { name: 'Renamed App' }),
            targetAppUuid: EXISTING_APP_UUID,
        } as ImportAppCodeRequestBody);

        expect(result.action).toBe('unchanged');
        expect(appModel.updateApp).toHaveBeenCalledWith(
            EXISTING_APP_UUID,
            PROJECT_UUID,
            { name: 'Renamed App' },
        );
        expect(schedulerClient.appBuildFromSource).not.toHaveBeenCalled();
    });
});

describe('AppGenerateService.importAppCode external connection links', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        s3SendSpy.mockResolvedValue({});
    });

    const CONN_UUID = 'conn-uuid-1';
    const makeConnection = (overrides: Record<string, unknown> = {}) => ({
        externalConnectionUuid: CONN_UUID,
        organizationUuid: PROJECT_ORG_UUID,
        projectUuid: PROJECT_UUID,
        slug: 'stripe-api',
        name: 'Stripe API',
        allowDataAppBuilderLinking: true,
        ...overrides,
    });

    const mockBuilderAbility = (service: AppGenerateService) => {
        const can = (_action: string, value: unknown) => {
            if (
                typeof value === 'object' &&
                value !== null &&
                'allowDataAppBuilderLinking' in value
            ) {
                return value.allowDataAppBuilderLinking === true;
            }
            return true;
        };
        vi.spyOn(
            service as unknown as { createAuditedAbility: () => unknown },
            'createAuditedAbility',
        ).mockReturnValue({
            can,
            cannot: (action: string, value: unknown) => !can(action, value),
        });
    };

    it('reconciles manifest links by slug in the target project', async () => {
        const { service, appModel, externalConnectionModel } = buildService();
        appModel.findApp.mockResolvedValue(undefined);
        externalConnectionModel.findBySlug.mockResolvedValue(makeConnection());

        const result = await service.importAppCode(makeUser(), PROJECT_UUID, {
            code: makeCode(undefined, {
                externalConnections: [
                    { alias: 'stripe', connectionSlug: 'stripe-api' },
                ],
            }),
        } as ImportAppCodeRequestBody);

        expect(externalConnectionModel.findBySlug).toHaveBeenCalledWith(
            PROJECT_UUID,
            PROJECT_ORG_UUID,
            'stripe-api',
        );
        expect(externalConnectionModel.replaceAppLinks).toHaveBeenCalledWith(
            NEW_APP_UUID,
            [{ externalConnectionUuid: CONN_UUID, alias: 'stripe' }],
        );
        expect(result.warnings).toEqual([]);
    });

    it('allows a builder to link an admin-enabled connection from the manifest', async () => {
        const { service, appModel, externalConnectionModel } = buildService();
        appModel.findApp.mockResolvedValue(undefined);
        externalConnectionModel.findBySlug.mockResolvedValue(makeConnection());
        mockBuilderAbility(service);

        await service.importAppCode(makeUser(), PROJECT_UUID, {
            code: makeCode(undefined, {
                externalConnections: [
                    { alias: 'stripe', connectionSlug: 'stripe-api' },
                ],
            }),
        } as ImportAppCodeRequestBody);

        expect(externalConnectionModel.replaceAppLinks).toHaveBeenCalledWith(
            NEW_APP_UUID,
            [{ externalConnectionUuid: CONN_UUID, alias: 'stripe' }],
        );
    });

    it('skips an integration in the manifest with a warning, keeping other links', async () => {
        const { service, appModel, externalConnectionModel } = buildService();
        appModel.findApp.mockResolvedValue(undefined);
        externalConnectionModel.findBySlug.mockImplementation(
            async (_project: string, _org: string, slug: string) =>
                slug === 'pylon'
                    ? makeConnection({ kind: 'live_source' })
                    : makeConnection(),
        );

        const result = await service.importAppCode(makeUser(), PROJECT_UUID, {
            code: makeCode(undefined, {
                externalConnections: [
                    { alias: 'stripe', connectionSlug: 'stripe-api' },
                    { alias: 'support', connectionSlug: 'pylon' },
                ],
            }),
        } as ImportAppCodeRequestBody);

        expect(externalConnectionModel.replaceAppLinks).toHaveBeenCalledWith(
            NEW_APP_UUID,
            [{ externalConnectionUuid: CONN_UUID, alias: 'stripe' }],
        );
        expect(result.warnings).toEqual([
            expect.stringContaining('"pylon" is a live data source'),
        ]);
    });

    it('warns and skips a missing slug while still applying resolvable links', async () => {
        const { service, appModel, externalConnectionModel } = buildService();
        appModel.findApp.mockResolvedValue(undefined);
        externalConnectionModel.findBySlug.mockImplementation(
            async (_project: string, _org: string, slug: string) =>
                slug === 'stripe-api' ? makeConnection() : undefined,
        );

        const result = await service.importAppCode(makeUser(), PROJECT_UUID, {
            code: makeCode(undefined, {
                externalConnections: [
                    { alias: 'stripe', connectionSlug: 'stripe-api' },
                    { alias: 'crm', connectionSlug: 'hubspot' },
                ],
            }),
        } as ImportAppCodeRequestBody);

        expect(externalConnectionModel.replaceAppLinks).toHaveBeenCalledWith(
            NEW_APP_UUID,
            [{ externalConnectionUuid: CONN_UUID, alias: 'stripe' }],
        );
        expect(result.warnings).toHaveLength(1);
        expect(result.warnings[0]).toContain('hubspot');
        expect(result.warnings[0]).toContain('crm');
    });

    it('leaves links untouched when the manifest has no externalConnections field', async () => {
        const { service, appModel, externalConnectionModel } = buildService();
        appModel.findApp.mockResolvedValue(undefined);

        const result = await service.importAppCode(makeUser(), PROJECT_UUID, {
            code: makeCode(),
        } as ImportAppCodeRequestBody);

        expect(externalConnectionModel.replaceAppLinks).not.toHaveBeenCalled();
        expect(result.warnings).toEqual([]);
    });

    it('removes all links when the manifest carries an empty list', async () => {
        const { service, appModel, externalConnectionModel } = buildService();
        appModel.findApp.mockResolvedValue(undefined);

        await service.importAppCode(makeUser(), PROJECT_UUID, {
            code: makeCode(undefined, { externalConnections: [] }),
        } as ImportAppCodeRequestBody);

        expect(externalConnectionModel.findBySlug).not.toHaveBeenCalled();
        expect(externalConnectionModel.replaceAppLinks).toHaveBeenCalledWith(
            NEW_APP_UUID,
            [],
        );
    });

    it('rejects an invalid alias before creating the app', async () => {
        const { service, appModel } = buildService();
        appModel.findApp.mockResolvedValue(undefined);

        await expect(
            service.importAppCode(makeUser(), PROJECT_UUID, {
                code: makeCode(undefined, {
                    externalConnections: [
                        { alias: 'bad/alias', connectionSlug: 'stripe-api' },
                    ],
                }),
            } as ImportAppCodeRequestBody),
        ).rejects.toThrow(ParameterError);

        expect(appModel.createWithVersion).not.toHaveBeenCalled();
    });

    it('rejects duplicate aliases in the manifest', async () => {
        const { service, appModel } = buildService();
        appModel.findApp.mockResolvedValue(undefined);

        await expect(
            service.importAppCode(makeUser(), PROJECT_UUID, {
                code: makeCode(undefined, {
                    externalConnections: [
                        { alias: 'stripe', connectionSlug: 'stripe-api' },
                        { alias: 'stripe', connectionSlug: 'stripe-live' },
                    ],
                }),
            } as ImportAppCodeRequestBody),
        ).rejects.toThrow('Duplicate external connection alias');

        expect(appModel.createWithVersion).not.toHaveBeenCalled();
    });

    it('throws ForbiddenError when a builder links an admin-only connection', async () => {
        const { service, appModel, externalConnectionModel } = buildService();
        appModel.findApp.mockResolvedValue(undefined);
        externalConnectionModel.findBySlug.mockResolvedValue(
            makeConnection({ allowDataAppBuilderLinking: false }),
        );
        mockBuilderAbility(service);

        await expect(
            service.importAppCode(makeUser(), PROJECT_UUID, {
                code: makeCode(undefined, {
                    externalConnections: [
                        { alias: 'stripe', connectionSlug: 'stripe-api' },
                    ],
                }),
            } as ImportAppCodeRequestBody),
        ).rejects.toThrow(ForbiddenError);

        expect(appModel.createWithVersion).not.toHaveBeenCalled();
    });
});

describe('importAppCode slug identity', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        s3SendSpy.mockResolvedValue({});
    });

    const existingAppRow = {
        app_id: EXISTING_APP_UUID,
        project_uuid: PROJECT_UUID,
        space_uuid: null,
        created_by_user_uuid: USER_UUID,
        organization_uuid: PROJECT_ORG_UUID,
        name: 'Test App',
        description: 'A test app',
        slug: EXISTING_APP_SLUG,
        registry_slug: null,
    };

    it('appends when the manifest slug matches an app in the target project', async () => {
        const { service, appModel } = buildService();

        appModel.findAppBySlug.mockResolvedValue(existingAppRow);
        appModel.getLatestVersion.mockResolvedValue({ version: 4 });

        const result = await service.importAppCode(makeUser(), PROJECT_UUID, {
            code: makeCode(undefined, { slug: 'my-app' }),
            // Slug takes precedence even when a (different) targetAppUuid is set.
            targetAppUuid: 'some-other-app-uuid',
        } as ImportAppCodeRequestBody);

        expect(result.action).toBe('append');
        expect(result.appUuid).toBe(EXISTING_APP_UUID);
        expect(result.slug).toBe(EXISTING_APP_SLUG);
        expect(appModel.findAppBySlug).toHaveBeenCalledWith(
            PROJECT_UUID,
            'my-app',
        );
        expect(appModel.findApp).not.toHaveBeenCalled();
    });

    it.each([
        { slug: EXISTING_APP_SLUG, expectedAppUuid: null },
        { slug: 'historical-alias', expectedAppUuid: EXISTING_APP_UUID },
    ])(
        'protects a managed import from a collision or alias: %j',
        async ({ slug, expectedAppUuid }) => {
            const { service, appModel, schedulerClient } = buildService();
            appModel.findAppBySlug.mockResolvedValue(existingAppRow);

            await expect(
                service.importAppCode(
                    makeUser(),
                    PROJECT_UUID,
                    { code: makeCode(undefined, { slug }) },
                    { expectedAppUuid },
                ),
            ).rejects.toThrow(ConflictError);

            expect(appModel.createVersion).not.toHaveBeenCalled();
            expect(appModel.updateApp).not.toHaveBeenCalled();
            expect(schedulerClient.appBuildFromSource).not.toHaveBeenCalled();
        },
    );

    it('creates a managed app with a transactional ownership hook and no user upload event', async () => {
        const { service, appModel, analytics } = buildService();
        const recordOwnership = vi.fn();

        await service.importAppCode(
            makeUser(),
            PROJECT_UUID,
            { code: makeCode(undefined, { slug: NEW_APP_SLUG }) },
            {
                expectedAppUuid: null,
                onNewAppVersionCreated: recordOwnership,
            },
        );

        expect(appModel.createWithVersion.mock.calls[0].slice(-2)).toEqual([
            null,
            recordOwnership,
        ]);
        expect(analytics.track).not.toHaveBeenCalledWith(
            expect.objectContaining({ event: 'data_app.uploaded' }),
        );
    });

    it('creates with the exact manifest slug when no app has it', async () => {
        const { service, appModel } = buildService();

        appModel.findAppBySlug.mockResolvedValue(undefined);
        // The DB row round-trips the manifest slug exactly, so the response
        // should carry it too — not the default mock fixture's slug.
        appModel.createWithVersion.mockResolvedValueOnce({
            app: { app_id: NEW_APP_UUID, slug: 'my-app' },
            version: { version: 1 },
        });

        const result = await service.importAppCode(makeUser(), PROJECT_UUID, {
            code: makeCode(undefined, { slug: 'my-app' }),
        } as ImportAppCodeRequestBody);

        expect(result.action).toBe('create');
        expect(result.slug).toBe('my-app');
        expect(appModel.createWithVersion).toHaveBeenCalledWith(
            expect.objectContaining({ slug: 'my-app' }),
            { version: 1, prompt: '' },
            'pending',
            expect.any(Object),
            undefined,
            undefined,
            // Exact round-trip: the manifest slug must be forced, never
            // silently dedupe-suffixed.
            { forceSlug: true, thread: IMPORT_THREAD, vizPreview: null },
        );
    });

    it('createNew forces create and does not force the manifest slug', async () => {
        const { service, appModel } = buildService();

        appModel.findAppBySlug.mockResolvedValue(existingAppRow);

        const result = await service.importAppCode(makeUser(), PROJECT_UUID, {
            code: makeCode(undefined, { slug: 'my-app' }),
            createNew: true,
        } as ImportAppCodeRequestBody);

        expect(appModel.findAppBySlug).not.toHaveBeenCalled();
        expect(result.action).toBe('create');
        // The mocked createWithVersion returns NEW_APP_SLUG — distinct from
        // the manifest's 'my-app' — so this asserts the response reflects the
        // DB row, not (accidentally) the ignored manifest slug.
        expect(result.slug).toBe(NEW_APP_SLUG);
        expect(appModel.createWithVersion).toHaveBeenCalledOnce();
        const [appArg] = appModel.createWithVersion.mock.calls[0];
        expect(appArg).not.toHaveProperty('slug');
    });

    it('falls back to targetAppUuid append for pre-slug manifests', async () => {
        const { service, appModel } = buildService();

        appModel.findApp.mockResolvedValue(existingAppRow);
        appModel.getLatestVersion.mockResolvedValue({ version: 4 });

        const result = await service.importAppCode(makeUser(), PROJECT_UUID, {
            code: makeCode(),
            targetAppUuid: EXISTING_APP_UUID,
        } as ImportAppCodeRequestBody);

        expect(result.action).toBe('append');
        expect(result.appUuid).toBe(EXISTING_APP_UUID);
        expect(result.slug).toBe(EXISTING_APP_SLUG);
        expect(appModel.findAppBySlug).not.toHaveBeenCalled();
        expect(appModel.findApp).toHaveBeenCalledWith(
            EXISTING_APP_UUID,
            PROJECT_UUID,
        );
    });

    it('still 404s a targetAppUuid missing from the project (pre-slug path)', async () => {
        const { service, appModel } = buildService();

        appModel.findApp.mockResolvedValue(undefined);

        await expect(
            service.importAppCode(makeUser(), PROJECT_UUID, {
                code: makeCode(),
                targetAppUuid: EXISTING_APP_UUID,
            } as ImportAppCodeRequestBody),
        ).rejects.toThrow(ParameterError);

        expect(appModel.findAppBySlug).not.toHaveBeenCalled();
        expect(appModel.createWithVersion).not.toHaveBeenCalled();
    });
});

describe('importAppCode slug validation', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        s3SendSpy.mockResolvedValue({});
    });

    it('rejects a path-traversal slug before any app lookup', async () => {
        const { service, appModel } = buildService();

        await expect(
            service.importAppCode(makeUser(), PROJECT_UUID, {
                code: makeCode(undefined, { slug: '../evil' }),
            } as ImportAppCodeRequestBody),
        ).rejects.toThrow(ParameterError);

        expect(appModel.findAppBySlug).not.toHaveBeenCalled();
        expect(appModel.findApp).not.toHaveBeenCalled();
        expect(appModel.createWithVersion).not.toHaveBeenCalled();
    });

    it('rejects an absolute-path-style slug before any app lookup', async () => {
        const { service, appModel } = buildService();

        await expect(
            service.importAppCode(makeUser(), PROJECT_UUID, {
                code: makeCode(undefined, { slug: '/etc/passwd' }),
            } as ImportAppCodeRequestBody),
        ).rejects.toThrow(ParameterError);

        expect(appModel.findAppBySlug).not.toHaveBeenCalled();
    });

    it('rejects an over-length (300 char) slug before any app lookup', async () => {
        const { service, appModel } = buildService();
        const longSlug = 'a'.repeat(300);

        await expect(
            service.importAppCode(makeUser(), PROJECT_UUID, {
                code: makeCode(undefined, { slug: longSlug }),
            } as ImportAppCodeRequestBody),
        ).rejects.toThrow(ParameterError);

        expect(appModel.findAppBySlug).not.toHaveBeenCalled();
    });

    it('still accepts a valid slug and proceeds to create as before', async () => {
        const { service, appModel } = buildService();
        appModel.findAppBySlug.mockResolvedValue(undefined);

        const result = await service.importAppCode(makeUser(), PROJECT_UUID, {
            code: makeCode(undefined, { slug: 'my-app-2' }),
        } as ImportAppCodeRequestBody);

        expect(result.action).toBe('create');
        expect(appModel.findAppBySlug).toHaveBeenCalledWith(
            PROJECT_UUID,
            'my-app-2',
        );
        expect(appModel.createWithVersion).toHaveBeenCalledWith(
            expect.objectContaining({ slug: 'my-app-2' }),
            { version: 1, prompt: '' },
            'pending',
            expect.any(Object),
            undefined,
            undefined,
            { forceSlug: true, thread: IMPORT_THREAD, vizPreview: null },
        );
    });
});

describe('AppGenerateService.authorizeConsumerQuery', () => {
    const metricQuery: MetricQuery = {
        exploreName: 'orders',
        dimensions: ['orders_country'],
        metrics: ['orders_revenue'],
        filters: {},
        sorts: [],
        limit: 100,
        tableCalculations: [],
    };
    const extract = (source: string) =>
        extractDataAppDataReferences([
            {
                path: 'src/App.tsx',
                content: `import { query } from '@lightdash/query-sdk'; ${source}`,
            },
        ]);
    const dataReferences = extract(
        "query('orders').dimensions(['country']).metrics(['revenue']);",
    );
    const mintFor = (version: number) =>
        mintPreviewToken(
            {
                active: 'test-lightdash-secret',
                fallbacks: [],
                all: ['test-lightdash-secret'],
            },
            NEW_APP_UUID,
            version,
            USER_UUID,
            PROJECT_ORG_UUID,
            PROJECT_UUID,
        );
    const request = {
        account: {
            isRegisteredUser: () => true,
            user: { id: USER_UUID },
        } as never,
        projectUuid: PROJECT_UUID,
        organizationUuid: PROJECT_ORG_UUID,
        previewToken: mintFor(2),
        metricQuery,
    };
    const setup = (opts: { consumerAccessEnabled?: boolean } = {}) => {
        const result = buildService(opts);
        result.appModel.findApp.mockResolvedValue({
            app_id: NEW_APP_UUID,
            project_uuid: PROJECT_UUID,
            organization_uuid: PROJECT_ORG_UUID,
            space_uuid: 'space-uuid',
            created_by_user_uuid: 'author-uuid',
        });
        result.appModel.getLatestReadyVersion.mockResolvedValue({
            version: 2,
            status: 'ready',
            data_references: dataReferences,
            consumer_data_references: dataReferences,
        });
        return result;
    };

    it('authorizes from the frozen snapshot of the latest ready version', async () => {
        const { service, appModel } = setup();
        await expect(service.authorizeConsumerQuery(request)).resolves.toEqual({
            appUuid: NEW_APP_UUID,
            version: 2,
        });
        expect(appModel.getLatestReadyVersion).toHaveBeenCalledWith(
            NEW_APP_UUID,
        );
        expect(appModel.updateVersionDataReferences).not.toHaveBeenCalled();
        expect(
            appModel.freezeVersionConsumerDataReferences,
        ).not.toHaveBeenCalled();
    });

    it('ignores fields added to data_references after the snapshot was frozen', async () => {
        const { service, appModel } = setup();
        appModel.getLatestReadyVersion.mockResolvedValue({
            version: 2,
            status: 'ready',
            data_references: extract(
                "query('orders').dimensions(['country', 'email']).metrics(['revenue']);",
            ),
            consumer_data_references: dataReferences,
        });
        await expect(
            service.authorizeConsumerQuery({
                ...request,
                metricQuery: { ...metricQuery, dimensions: ['orders_email'] },
            }),
        ).rejects.toThrow(ForbiddenError);
    });

    it('denies versions without a frozen snapshot', async () => {
        const { service, appModel } = setup();
        appModel.getLatestReadyVersion.mockResolvedValue({
            version: 2,
            status: 'ready',
            data_references: dataReferences,
            consumer_data_references: null,
        });
        await expect(service.authorizeConsumerQuery(request)).rejects.toThrow(
            ForbiddenError,
        );
    });

    it.each([
        ['an older version', 1],
        ['a version that is not ready yet', 3],
    ])('denies a token for %s', async (_, version) => {
        const { service } = setup();
        await expect(
            service.authorizeConsumerQuery({
                ...request,
                previewToken: mintFor(version),
            }),
        ).rejects.toMatchObject({
            message: expect.stringContaining('newer version'),
            data: { code: DATA_APP_NEWER_VERSION_CODE },
        });
    });

    it('denies when the app has no ready version', async () => {
        const { service, appModel } = setup();
        appModel.getLatestReadyVersion.mockResolvedValue(null);
        await expect(service.authorizeConsumerQuery(request)).rejects.toThrow(
            ForbiddenError,
        );
    });

    it('denies every consumer query when the flag is off', async () => {
        const { service, appModel } = setup({ consumerAccessEnabled: false });
        await expect(service.authorizeConsumerQuery(request)).rejects.toThrow(
            ForbiddenError,
        );
        expect(appModel.findApp).not.toHaveBeenCalled();
    });

    it.each([
        { previewToken: 'forged-token' },
        { projectUuid: 'another-project' },
        { organizationUuid: 'another-org' },
        {
            account: {
                isRegisteredUser: () => true,
                user: { id: 'another-user' },
            } as never,
        },
    ])(
        'rejects tokens outside the current account and project: %j',
        async (overrides) => {
            const { service, appModel } = setup();
            await expect(
                service.authorizeConsumerQuery({ ...request, ...overrides }),
            ).rejects.toThrow(ForbiddenError);
            expect(appModel.getLatestReadyVersion).not.toHaveBeenCalled();
        },
    );

    it('rechecks app access even with a valid token', async () => {
        const { service } = setup();
        vi.spyOn(
            service as unknown as { createAuditedAbility: () => unknown },
            'createAuditedAbility',
        ).mockReturnValue({ cannot: () => true });
        await expect(service.authorizeConsumerQuery(request)).rejects.toThrow(
            ForbiddenError,
        );
    });

    describe('custom role with view:DataApp and no Explore', () => {
        const CUSTOM_ROLE_UUID = 'custom-role-uuid';
        const ability = getUserAbilityBuilder({
            user: {
                role: OrganizationMemberRole.MEMBER,
                organizationUuid: PROJECT_ORG_UUID,
                userUuid: USER_UUID,
                roleUuid: CUSTOM_ROLE_UUID,
            },
            projectProfiles: [],
            permissionsConfig: {
                pat: { enabled: false, allowedOrgRoles: [] },
            },
            customRoleScopes: {
                [CUSTOM_ROLE_UUID]: [
                    'view:Project',
                    'view:Space',
                    'view:DataApp',
                ],
            },
            customRolesEnabled: true,
        }).builder.build();
        const setupCustomRole = (opts: { consumerAccessEnabled?: boolean }) => {
            const result = setup(opts);
            result.spacePermissionService.resolveAccess.mockResolvedValue({
                inheritsFromOrgOrProject: true,
                access: [],
            });
            vi.spyOn(
                result.service as unknown as {
                    createAuditedAbility: () => unknown;
                },
                'createAuditedAbility',
            ).mockReturnValue(ability);
            return result;
        };

        it('is a consumer: it can view the app but not Explore', () => {
            expect(
                ability.can(
                    'view',
                    subject('DataApp', {
                        organizationUuid: PROJECT_ORG_UUID,
                        projectUuid: PROJECT_UUID,
                        inheritsFromOrgOrProject: true,
                    }),
                ),
            ).toBe(true);
            expect(
                ability.can(
                    'view',
                    subject('Explore', {
                        organizationUuid: PROJECT_ORG_UUID,
                        projectUuid: PROJECT_UUID,
                    }),
                ),
            ).toBe(false);
        });

        it('runs app queries through the snapshot when the flag is on', async () => {
            const { service } = setupCustomRole({});
            await expect(
                service.authorizeConsumerQuery(request),
            ).resolves.toEqual({ appUuid: NEW_APP_UUID, version: 2 });
        });

        it('is denied when the flag is off', async () => {
            const { service } = setupCustomRole({
                consumerAccessEnabled: false,
            });
            await expect(
                service.authorizeConsumerQuery(request),
            ).rejects.toThrow(ForbiddenError);
        });
    });

    it('rejects a query for fields missing from the snapshot', async () => {
        const { service } = setup();
        await expect(
            service.authorizeConsumerQuery({
                ...request,
                metricQuery: { ...metricQuery, dimensions: ['orders_email'] },
            }),
        ).rejects.toThrow(ForbiddenError);
    });

    it('rejects a query against another explore', async () => {
        const { service } = setup();
        await expect(
            service.authorizeConsumerQuery({
                ...request,
                metricQuery: {
                    ...metricQuery,
                    exploreName: 'customers',
                    dimensions: ['customers_email'],
                    metrics: [],
                },
            }),
        ).rejects.toThrow(ForbiddenError);
    });

    describe('stored consumer queries', () => {
        const source = {
            account: request.account,
            projectUuid: PROJECT_UUID,
            appUuid: NEW_APP_UUID,
        };

        it('allows reads and reruns recorded on the latest ready version', async () => {
            const { service } = setup();
            await expect(
                service.assertCanViewQuerySource({ ...source, version: 2 }),
            ).resolves.toBeUndefined();
        });

        it('denies reads and reruns once the flag is off, even with a cached ability', async () => {
            // The mocked ability still allows view:DataApp, as a cached
            // session would right after the flag is turned off.
            const { service } = setup({ consumerAccessEnabled: false });
            await expect(
                service.assertCanViewQuerySource({ ...source, version: 2 }),
            ).rejects.toThrow(ForbiddenError);
        });

        it('denies reads and reruns recorded on an older version', async () => {
            const { service } = setup();
            await expect(
                service.assertCanViewQuerySource({ ...source, version: 1 }),
            ).rejects.toThrow('newer version');
        });
    });

    describe('explores named differently from their base table', () => {
        const reportReferences = extract(
            "query('orders_report').dimensions(['country']).metrics(['revenue']);",
        );
        const reportQuery = {
            ...metricQuery,
            exploreName: 'orders_report',
        };
        const setupReport = () => {
            const result = setup();
            result.appModel.getLatestReadyVersion.mockResolvedValue({
                version: 2,
                status: 'ready',
                data_references: reportReferences,
                consumer_data_references: reportReferences,
            });
            return result;
        };

        it('accepts the base-table field ids the SDK sends', async () => {
            const { service } = setupReport();
            await expect(
                service.authorizeConsumerQuery({
                    ...request,
                    metricQuery: reportQuery,
                }),
            ).resolves.toEqual({ appUuid: NEW_APP_UUID, version: 2 });
        });

        it('rejects explore-name field ids, which are not real fields', async () => {
            const { service } = setupReport();
            await expect(
                service.authorizeConsumerQuery({
                    ...request,
                    metricQuery: {
                        ...reportQuery,
                        dimensions: ['orders_report_country'],
                        metrics: ['orders_report_revenue'],
                    },
                }),
            ).rejects.toThrow(ForbiddenError);
        });
    });
});

describe('AppGenerateService consumer reference snapshot', () => {
    const makeSourceTar = (files: { path: string; content: string }[]) =>
        new Promise<Buffer>((resolve, reject) => {
            const packer = tarPack();
            const chunks: Buffer[] = [];
            packer.on('data', (chunk: Buffer) => chunks.push(chunk));
            packer.on('end', () => resolve(Buffer.concat(chunks)));
            packer.on('error', reject);
            files.forEach((file) =>
                packer.entry({ name: file.path }, file.content),
            );
            packer.finalize();
        });

    it('never freezes from the background refresh path', async () => {
        const { service, appModel } = buildService();
        const tar = await makeSourceTar([
            {
                path: 'src/App.tsx',
                content:
                    "import { query } from '@lightdash/query-sdk'; query('orders').dimensions(['email']);",
            },
        ]);
        s3SendSpy.mockImplementation(async (command: unknown) =>
            command instanceof GetObjectCommand
                ? { Body: Readable.from([tar]) }
                : {},
        );
        await (
            service as unknown as {
                refreshVersionDataReferences: (
                    appUuid: string,
                    version: number,
                ) => Promise<unknown>;
            }
        ).refreshVersionDataReferences(NEW_APP_UUID, 2);
        expect(appModel.updateVersionDataReferences).toHaveBeenCalled();
        expect(
            appModel.freezeVersionConsumerDataReferences,
        ).not.toHaveBeenCalled();
    });
});
