import {
    BigqueryAuthenticationType,
    DatabricksAuthenticationType,
    DbtProjectType,
    FeatureFlags,
    JobStatusType,
    JobStepType,
    NotFoundError,
    ProjectType,
    RedshiftAuthenticationType,
    RequestMethod,
    SnowflakeAuthenticationType,
    WarehouseTypes,
    type CreateBigqueryCredentials,
    type CreateDatabricksCredentials,
    type CreatePostgresCredentials,
    type CreateProject,
    type CreateProjectOptionalCredentials,
    type CreateRedshiftCredentials,
    type CreateSnowflakeCredentials,
    type CreateWarehouseCredentials,
    type SessionUser,
} from '@lightdash/common';
import {
    exchangeDatabricksOAuthCredentials,
    refreshDatabricksOAuthToken,
    warehouseClientFromCredentials,
} from '@lightdash/warehouses';
import { lightdashConfigMock } from '../../config/lightdashConfig.mock';
import { type ProjectModel } from '../../models/ProjectModel/ProjectModel';
import { singleRouteProjectModelMethods } from '../../models/ProjectModel/ProjectModel.mock';
import { createDatabase } from '../../models/RefreshTokenRotation/fakeKnex.mock';
import { RefreshTokenRotation } from '../../models/RefreshTokenRotation/RefreshTokenRotation';
import { type SshKeyPairModel } from '../../models/SshKeyPairModel';
import { type UserWarehouseCredentialsModel } from '../../models/UserWarehouseCredentials/UserWarehouseCredentialsModel';
import { projectAdapterFromConfig } from '../../projectAdapters/projectAdapter';
import { type ProjectAdapter } from '../../types';
import { warehouseClientMock } from '../../utils/QueryBuilder/MetricQueryBuilder.mock';
import { UserService } from '../UserService';
import {
    SSH_TUNNEL_KEY_MISSING_MESSAGE,
    SSH_TUNNEL_KEY_UNKNOWN_MESSAGE,
} from '../WarehouseClientFactory/resolvers/SshTunnelCredentialResolver';
import { type CheckGoogleRefreshToken } from './previewBigquerySsoCredentials';
import { ProjectService, type ProjectServiceArguments } from './ProjectService';
import {
    buildAccount,
    projectWithSensitiveFields,
    user,
} from './ProjectService.mock';

const { disconnect } = vi.hoisted(() => ({
    disconnect: vi.fn(async () => undefined),
}));
vi.mock('@lightdash/warehouses', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@lightdash/warehouses')>()),
    exchangeDatabricksOAuthCredentials: vi.fn(),
    refreshDatabricksOAuthToken: vi.fn(),
    warehouseClientFromCredentials: vi.fn(),
    SshTunnel: vi.fn().mockImplementation(function MockSshTunnel(
        this: {
            overrideCredentials: CreateWarehouseCredentials;
            connect: () => Promise<CreateWarehouseCredentials>;
            disconnect: () => Promise<void>;
        },
        credentials: CreateWarehouseCredentials,
    ) {
        this.overrideCredentials = credentials;
        this.connect = async () => credentials;
        this.disconnect = disconnect;
    }),
}));

vi.mock('../../auth/databricksOAuthRefresh', () => ({
    refreshDatabricksOAuthTokenWithDeadline: (
        ...args: Parameters<typeof refreshDatabricksOAuthToken>
    ) => refreshDatabricksOAuthToken(...args),
}));
vi.mock('../../projectAdapters/projectAdapter', () => ({
    projectAdapterFromConfig: vi.fn(),
}));

const databricks = (
    authenticationType = DatabricksAuthenticationType.OAUTH_M2M,
): CreateDatabricksCredentials => ({
    type: WarehouseTypes.DATABRICKS,
    authenticationType,
    serverHostName: 'workspace.databricks.com',
    httpPath: '/sql/compile',
    catalog: 'compile_catalog',
    database: 'compile_schema',
    oauthClientId: 'project-client',
    token: undefined,
    refreshToken: 'project-refresh',
});
const snowflake = (): CreateSnowflakeCredentials => ({
    type: WarehouseTypes.SNOWFLAKE,
    authenticationType: SnowflakeAuthenticationType.SSO,
    account: 'account',
    user: 'stored-user',
    database: 'database',
    warehouse: 'warehouse',
    schema: 'schema',
    token: undefined,
    refreshToken: 'stored-refresh',
});

const workerUser: SessionUser = {
    ...user,
    organizationUuid: projectWithSensitiveFields.organizationUuid,
    organizationName: 'organisation',
    organizationCreatedAt: new Date('2026-01-01'),
};
const createStop = new Error('stop after create credential testing');
const setup = (
    credentials: CreateWarehouseCredentials,
    {
        enabled = true,
        compileEnabled = true,
        dbtType = DbtProjectType.NONE,
        preview = false,
    }: {
        preview?: boolean;
        enabled?: boolean;
        compileEnabled?: boolean;
        dbtType?: DbtProjectType.NONE | DbtProjectType.DBT_CLOUD_IDE;
    } = {},
) => {
    const project = {
        ...projectWithSensitiveFields,
        warehouseConnection: credentials,
        type: preview ? ProjectType.PREVIEW : ProjectType.DEFAULT,
        upstreamProjectUuid: preview ? 'upstream' : undefined,
        dbtConnection:
            dbtType === DbtProjectType.NONE
                ? { type: DbtProjectType.NONE as const }
                : projectWithSensitiveFields.dbtConnection,
    };
    const projectModel = {
        ...singleRouteProjectModelMethods,
        getOwnWarehouseCredentialsForProject: vi.fn(
            async (): Promise<CreateWarehouseCredentials> =>
                project.warehouseConnection,
        ),
        getWithSensitiveFields: vi.fn(async () => project),
        getSummary: vi.fn(async () => project),
        getWarehouseCredentialsForBinding: vi.fn(async () => credentials),
        getPrimaryDbtSourceBinding: vi.fn(async () => null),
        getWarehouseCredentialsForProject: vi.fn(
            async () => project.warehouseConnection,
        ),
        getProjectWarehouseConfig: vi.fn(async () => ({})),
        getWarehouseClientFromCredentials: vi.fn<
            ProjectModel['getWarehouseClientFromCredentials']
        >((value, options) => warehouseClientFromCredentials(value, options)),
        rotateRefreshToken: vi.fn(async () => undefined),
        update: vi.fn<ProjectModel['update']>(async () => undefined),
    };
    const userWarehouseCredentialsModel = {
        getByUuidWithSecrets: vi.fn(
            async (): Promise<
                Awaited<
                    ReturnType<
                        UserWarehouseCredentialsModel['getByUuidWithSecrets']
                    >
                >
            > =>
                userWarehouseCredentialsModel.findForProjectWithSecrets.mock.results.at(
                    -1,
                )?.value,
        ),
        findForProjectWithSecrets:
            vi.fn<UserWarehouseCredentialsModel['findForProjectWithSecrets']>(),
        findDatabricksOauthU2mForHostWithSecrets:
            vi.fn<
                UserWarehouseCredentialsModel['findDatabricksOauthU2mForHostWithSecrets']
            >(),
        rotateRefreshToken: vi.fn(async () => undefined),
    };
    const userOAuthGrantsModel = {
        getRefreshToken: vi.fn(async () => 'submitted-user-refresh'),
    };
    const steps: JobStepType[] = [];
    const failedSteps: JobStepType[] = [];
    const jobModel = {
        create: vi.fn(async () => undefined),
        update: vi.fn(async () => undefined),
        setPendingJobsToSkipped: vi.fn(async () => undefined),
        tryJobStep: vi.fn(
            async <T>(
                _job: string,
                step: JobStepType,
                fn: () => Promise<T>,
            ): Promise<T> => {
                steps.push(step);
                if (step === JobStepType.CREATING_PROJECT) throw createStop;
                try {
                    return await fn();
                } catch (error) {
                    failedSteps.push(step);
                    throw error;
                }
            },
        ),
    };
    const sshKeyPairModel = {
        find: vi.fn<SshKeyPairModel['find']>(async () => ({
            publicKey: 'organization-public-key',
            organizationUuid: project.organizationUuid,
            privateKey: 'resolved-organization-private-key',
        })),
    };
    const analytics = { track: vi.fn() };
    const featureFlagModel = {
        get: vi.fn(async (_input: { featureFlagId: FeatureFlags }) => ({
            enabled: false,
        })),
    };
    const service = new ProjectService({
        refreshTokenRotation: new RefreshTokenRotation({
            database: createDatabase().database,
        }),
        lightdashConfig: {
            ...lightdashConfigMock,
            staticIp: '192.0.2.1',
            warehouseClient: {
                ...lightdashConfigMock.warehouseClient,
                resolveTestAndCompileCredentials: enabled,
                resolveCompileCredentials: compileEnabled,
            },
        },
        projectModel,
        sshKeyPairModel,
        userWarehouseCredentialsModel,
        userOAuthGrantsModel,
        jobModel,
        analytics,
        schedulerClient: {
            testAndCompileProject: vi.fn(async () => undefined),
        },
        adminNotificationService: {
            notifyConnectionSettingsChange: vi.fn(async () => undefined),
        },
        featureFlagModel,
    } as unknown as ProjectServiceArguments);
    const resolve = vi.spyOn(
        service.warehouseClientFactory,
        'resolveWarehouseCredentials',
    );
    const acquire = vi.spyOn(
        service.warehouseClientFactory,
        'acquireWarehouseConnection',
    );
    return {
        service,
        project,
        projectModel,
        sshKeyPairModel,
        featureFlagModel,
        userWarehouseCredentialsModel,
        userOAuthGrantsModel,
        jobModel,
        steps,
        failedSteps,
        analytics,
        resolve,
        acquire,
        worker: () =>
            service.testAndCompileProject(
                workerUser,
                project.projectUuid,
                RequestMethod.WEB_APP,
                'worker-job',
            ),
        create: () =>
            service._create(
                workerUser,
                {
                    ...project,
                } as CreateProject,
                'create-job',
                RequestMethod.WEB_APP,
            ),
    };
};

const setUserFallback = (
    fixture: ReturnType<typeof setup>,
    host = 'https://WORKSPACE.databricks.com/',
) => {
    fixture.userWarehouseCredentialsModel.findForProjectWithSecrets.mockResolvedValue(
        {
            uuid: 'user-credential-uuid',
            expiresAt: null,
            credentials: {
                ...databricks(DatabricksAuthenticationType.OAUTH_U2M),
                serverHostName: host,
                oauthClientId: 'user-client',
                token: 'user-access',
                refreshToken: 'user-refresh',
            },
        } as Awaited<
            ReturnType<
                UserWarehouseCredentialsModel['findForProjectWithSecrets']
            >
        >,
    );
};

const adapterTest = vi.fn();
const destroy = vi.fn(async () => undefined);
beforeEach(() => {
    adapterTest.mockReset();
    vi.mocked(warehouseClientFromCredentials).mockReset();
    vi.mocked(refreshDatabricksOAuthToken).mockResolvedValue({
        accessToken: 'refreshed-access',
        refreshToken: 'rotated-refresh',
        expiresIn: 3600,
    });
    vi.mocked(exchangeDatabricksOAuthCredentials).mockResolvedValue({
        accessToken: 'exchanged-access',
        refreshToken: 'exchanged-refresh',
    });
    vi.spyOn(UserService, 'generateSnowflakeAccessToken').mockResolvedValue({
        accessToken: 'refreshed-snowflake',
        refreshToken: 'rotated-snowflake',
    });
    vi.mocked(warehouseClientFromCredentials).mockImplementation(
        (credentials) => {
            if (
                (credentials.type === WarehouseTypes.SNOWFLAKE ||
                    credentials.type === WarehouseTypes.DATABRICKS) &&
                !credentials.token
            ) {
                throw new Error(
                    'OAuth access token is required for client construction',
                );
            }
            return { ...warehouseClientMock, credentials };
        },
    );
    adapterTest.mockImplementation(
        async (credentials: CreateWarehouseCredentials) => {
            if (
                (credentials.type === WarehouseTypes.SNOWFLAKE ||
                    credentials.type === WarehouseTypes.DATABRICKS) &&
                ![
                    'refreshed-access',
                    'exchanged-access',
                    'refreshed-snowflake',
                ].includes(credentials.token ?? '')
            ) {
                throw new Error('warehouse rejected stale token');
            }
        },
    );
    vi.mocked(projectAdapterFromConfig).mockImplementation(
        async (_dbt, client) =>
            ({
                test: () => adapterTest(client.credentials),
                destroy,
                getLightdashProjectConfig: vi.fn(async () => ({})),
            }) as unknown as ProjectAdapter,
    );
});
afterEach(() => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
});

it.each([false, true])(
    'test and compile uses the loaded project organization without a summary read when explicit credentials is %s',
    async (enabled) => {
        const f = setup(databricks());
        f.featureFlagModel.get.mockImplementation(
            async ({ featureFlagId }) => ({
                enabled:
                    featureFlagId === FeatureFlags.DbtExplicitCredentials &&
                    enabled,
            }),
        );

        await f.worker();

        expect(
            f.projectModel.getWithSensitiveFields,
        ).toHaveBeenCalledExactlyOnceWith(f.project.projectUuid);
        expect(f.projectModel.getSummary).not.toHaveBeenCalled();
        expect(f.featureFlagModel.get).toHaveBeenCalledWith({
            user: { organizationUuid: f.project.organizationUuid },
            featureFlagId: FeatureFlags.DbtExplicitCredentials,
        });
    },
);

it.each([false, true])(
    'creation uses the actor organization without a summary read when explicit credentials is %s',
    async (enabled) => {
        const f = setup(databricks());
        f.featureFlagModel.get.mockImplementation(
            async ({ featureFlagId }) => ({
                enabled:
                    featureFlagId === FeatureFlags.DbtExplicitCredentials &&
                    enabled,
            }),
        );

        await expect(f.create()).rejects.toThrow(createStop);

        expect(f.projectModel.getSummary).not.toHaveBeenCalled();
        expect(f.featureFlagModel.get).toHaveBeenCalledWith({
            user: { organizationUuid: workerUser.organizationUuid },
            featureFlagId: FeatureFlags.DbtExplicitCredentials,
        });
    },
);

const authCases = [
    {
        name: 'Snowflake SSO',
        credentials: snowflake(),
        token: 'refreshed-snowflake',
        rotated: 'rotated-snowflake',
    },
    {
        name: 'Databricks M2M refresh',
        credentials: databricks(),
        token: 'refreshed-access',
        rotated: 'rotated-refresh',
    },
    {
        name: 'Databricks M2M exchange',
        credentials: {
            ...databricks(),
            refreshToken: undefined,
            oauthClientSecret: 'client-secret',
        },
        token: 'exchanged-access',
        rotated: 'exchanged-refresh',
    },
    {
        name: 'Databricks U2M',
        credentials: databricks(DatabricksAuthenticationType.OAUTH_U2M),
        token: 'refreshed-access',
        rotated: 'rotated-refresh',
    },
    {
        name: 'Databricks U2M user fallback',
        credentials: {
            ...databricks(DatabricksAuthenticationType.OAUTH_U2M),
            refreshToken: undefined,
        },
        token: 'refreshed-access',
        rotated: 'rotated-refresh',
    },
];

describe('test-and-compile credential resolution', () => {
    describe.each([undefined, 'stale-access'])(
        'stored access token %s',
        (storedToken) => {
            it.each(authCases)(
                'worker resolves reloaded $name inside testing acquisition',
                async ({ name, credentials, token, rotated }) => {
                    const f = setup({ ...credentials, token: storedToken }, {});
                    if (name.endsWith('user fallback')) setUserFallback(f);
                    await f.worker();
                    expect(f.projectModel.getSummary).toHaveBeenCalledTimes(
                        name.endsWith('user fallback') ? 1 : 0,
                    );
                    expect(adapterTest).toHaveBeenCalledExactlyOnceWith(
                        expect.objectContaining({
                            token,
                            refreshToken: rotated,
                        }),
                    );
                    expect(f.resolve).toHaveBeenCalledExactlyOnceWith(
                        {
                            kind: 'binding',
                            projectUuid: f.project.projectUuid,
                            binding: { kind: 'original' },
                        },
                        expect.objectContaining({
                            purpose: 'compile',
                            queryContext: null,
                            actor: expect.objectContaining({
                                person: {
                                    userUuid: workerUser.userUuid,
                                    isRegisteredUser: true,
                                    isServiceAccount: false,
                                    serviceAccountUuid: null,
                                    oauthClientId: null,
                                },
                            }),
                        }),
                    );
                    expect(f.acquire).toHaveBeenCalledWith(
                        expect.objectContaining({
                            kind: 'compile',
                            tunnelOptions: {
                                staticIp: '192.0.2.1',
                                probeForward: true,
                            },
                        }),
                        expect.any(Object),
                    );
                    expect(
                        f.jobModel.tryJobStep.mock.invocationCallOrder[0],
                    ).toBeLessThan(f.resolve.mock.invocationCallOrder[0]);
                    expect(f.steps).toEqual([JobStepType.TESTING_ADAPTOR]);
                    expect(f.failedSteps).toEqual([]);
                    expect(destroy).toHaveBeenCalledOnce();
                    expect(disconnect).toHaveBeenCalledOnce();
                    expect(destroy.mock.invocationCallOrder[0]).toBeLessThan(
                        disconnect.mock.invocationCallOrder[0],
                    );
                    expect(
                        f.service.warehouseClientFactory.warehouseClients,
                    ).toEqual({});
                    if (name.endsWith('user fallback')) {
                        expect(
                            f.userWarehouseCredentialsModel.rotateRefreshToken,
                        ).toHaveBeenCalledExactlyOnceWith(
                            'user-credential-uuid',
                            'user-refresh',
                            rotated,
                            undefined,
                            expect.anything(),
                        );
                        expect(
                            refreshDatabricksOAuthToken,
                        ).toHaveBeenCalledExactlyOnceWith(
                            'workspace.databricks.com',
                            'user-client',
                            'user-refresh',
                            undefined,
                        );
                        expect(
                            f.projectModel.rotateRefreshToken,
                        ).not.toHaveBeenCalled();
                    } else if (credentials.refreshToken) {
                        expect(
                            f.projectModel.rotateRefreshToken,
                        ).toHaveBeenCalledExactlyOnceWith(
                            f.project.projectUuid,
                            credentials.refreshToken,
                            rotated,
                            expect.anything(),
                        );
                    } else {
                        expect(
                            f.projectModel.rotateRefreshToken,
                        ).not.toHaveBeenCalled();
                    }
                    expect(
                        f.userOAuthGrantsModel.getRefreshToken,
                    ).not.toHaveBeenCalled();
                    const endpoint =
                        credentials.type === WarehouseTypes.SNOWFLAKE
                            ? UserService.generateSnowflakeAccessToken
                            : refreshDatabricksOAuthToken;
                    expect(
                        vi.mocked(endpoint).mock.calls.length +
                            vi.mocked(exchangeDatabricksOAuthCredentials).mock
                                .calls.length,
                    ).toBe(1);
                },
            );
            it.each(authCases)(
                'switch off tests raw $name without refresh',
                async ({ credentials }) => {
                    const raw = { ...credentials, token: storedToken };
                    const f = setup(raw, {
                        enabled: false,
                        dbtType: DbtProjectType.DBT_CLOUD_IDE,
                    });
                    await expect(f.worker()).rejects.toThrow(
                        storedToken
                            ? 'warehouse rejected stale token'
                            : 'OAuth access token is required',
                    );
                    expect(
                        warehouseClientFromCredentials,
                    ).toHaveBeenCalledExactlyOnceWith(raw, expect.any(Object));
                    expect(f.resolve).not.toHaveBeenCalled();
                    expect(refreshDatabricksOAuthToken).not.toHaveBeenCalled();
                    expect(
                        exchangeDatabricksOAuthCredentials,
                    ).not.toHaveBeenCalled();
                    expect(
                        UserService.generateSnowflakeAccessToken,
                    ).not.toHaveBeenCalled();
                    expect(
                        f.projectModel.rotateRefreshToken,
                    ).not.toHaveBeenCalled();
                    expect(
                        f.userWarehouseCredentialsModel.rotateRefreshToken,
                    ).not.toHaveBeenCalled();
                    expect(f.failedSteps).toEqual([
                        JobStepType.TESTING_ADAPTOR,
                    ]);
                    expect(f.steps).toEqual([JobStepType.TESTING_ADAPTOR]);
                    expect(
                        f.jobModel.setPendingJobsToSkipped,
                    ).toHaveBeenCalledWith('worker-job');
                    expect(disconnect).toHaveBeenCalledOnce();
                    if (storedToken) {
                        expect(destroy).toHaveBeenCalledOnce();
                        expect(
                            destroy.mock.invocationCallOrder[0],
                        ).toBeLessThan(disconnect.mock.invocationCallOrder[0]);
                    }
                },
            );
        },
    );

    it.each(['refresh', 'construction', 'adapter test'])(
        'attributes %s failure to testing and never compiles',
        async (failure) => {
            const f = setup(snowflake(), {
                dbtType: DbtProjectType.DBT_CLOUD_IDE,
            });
            const error = new Error('controlled failure');
            if (failure === 'refresh')
                vi.mocked(
                    UserService.generateSnowflakeAccessToken,
                ).mockRejectedValueOnce(error);
            if (failure === 'construction')
                vi.mocked(
                    warehouseClientFromCredentials,
                ).mockImplementationOnce(() => {
                    throw error;
                });
            if (failure === 'adapter test')
                adapterTest.mockRejectedValueOnce(error);
            await expect(f.worker()).rejects.toThrow(
                failure === 'refresh'
                    ? 'Error refreshing snowflake token'
                    : 'controlled failure',
            );
            expect(f.steps).toEqual([JobStepType.TESTING_ADAPTOR]);
            expect(f.failedSteps).toEqual([JobStepType.TESTING_ADAPTOR]);
            expect(f.jobModel.update).toHaveBeenCalledWith('worker-job', {
                jobStatus: JobStatusType.ERROR,
            });
            expect(disconnect).toHaveBeenCalledTimes(
                failure === 'refresh' ? 0 : 1,
            );
            if (failure === 'adapter test') {
                expect(destroy).toHaveBeenCalledOnce();
                expect(destroy.mock.invocationCallOrder[0]).toBeLessThan(
                    disconnect.mock.invocationCallOrder[0],
                );
            }
        },
    );

    it.each([true, false])(
        'worker switch is independent of disabled compile resolution: %s',
        async (enabled) => {
            const f = setup(
                { ...snowflake(), token: 'stale-access' },
                { enabled, compileEnabled: false },
            );
            if (enabled) await f.worker();
            else
                await expect(f.worker()).rejects.toThrow(
                    'warehouse rejected stale token',
                );
            expect(
                UserService.generateSnowflakeAccessToken,
            ).toHaveBeenCalledTimes(enabled ? 1 : 0);
        },
    );

    describe.each([true, false])('create with switch %s', (enabled) => {
        it.each(authCases)(
            'preserves already-resolved submitted $name without a second refresh',
            async ({ name, credentials, token }) => {
                const f = setup(credentials, { enabled });
                if (name.endsWith('user fallback')) {
                    setUserFallback(f);
                    f.userWarehouseCredentialsModel.findDatabricksOauthU2mForHostWithSecrets.mockResolvedValue(
                        await f.userWarehouseCredentialsModel.findForProjectWithSecrets(
                            f.project.projectUuid,
                            workerUser.userUuid,
                            WarehouseTypes.DATABRICKS,
                            { strictPersonalOverlay: false },
                        ),
                    );
                }
                await expect(f.create()).rejects.toBe(createStop);
                expect(adapterTest).toHaveBeenCalledExactlyOnceWith(
                    expect.objectContaining({ token }),
                );
                expect(f.resolve).not.toHaveBeenCalled();
                expect(
                    vi.mocked(UserService.generateSnowflakeAccessToken).mock
                        .calls.length +
                        vi.mocked(refreshDatabricksOAuthToken).mock.calls
                            .length +
                        vi.mocked(exchangeDatabricksOAuthCredentials).mock.calls
                            .length,
                ).toBe(1);
                expect(destroy).toHaveBeenCalledOnce();
                expect(disconnect).toHaveBeenCalledOnce();
                expect(destroy.mock.invocationCallOrder[0]).toBeLessThan(
                    disconnect.mock.invocationCallOrder[0],
                );
            },
        );
    });

    describe.each([true, false])(
        'BigQuery preview repair with worker resolution %s',
        (enabled) => {
            it.each([true, false])(
                'checks once and repairs only a rejected token: %s',
                async (rejected) => {
                    const stale: CreateBigqueryCredentials = {
                        type: WarehouseTypes.BIGQUERY,
                        project: 'preview-project',
                        dataset: 'preview_dataset',
                        timeoutSeconds: undefined,
                        priority: undefined,
                        retries: undefined,
                        location: undefined,
                        maximumBytesBilled: undefined,
                        authenticationType: BigqueryAuthenticationType.SSO,
                        keyfileContents: {
                            type: 'authorized_user',
                            client_id: 'google-client',
                            refresh_token: 'preview-refresh',
                        },
                    };
                    const upstream: CreateBigqueryCredentials = {
                        ...stale,
                        project: 'upstream-project',
                        dataset: 'upstream_dataset',
                        keyfileContents: {
                            ...stale.keyfileContents,
                            refresh_token: 'upstream-refresh',
                        },
                    };
                    const f = setup(stale, { enabled });
                    f.project.type = ProjectType.PREVIEW;
                    f.project.upstreamProjectUuid = 'upstream-uuid';
                    const checkRefreshToken = vi.fn<CheckGoogleRefreshToken>(
                        async (keyfile) =>
                            rejected &&
                            keyfile.refresh_token === 'preview-refresh'
                                ? 'rejected'
                                : 'valid',
                    );
                    Object.assign(f.service, {
                        checkGoogleRefreshToken: checkRefreshToken,
                    });
                    let stored: CreateWarehouseCredentials = stale;
                    const readBinding = vi.fn<
                        ProjectModel['getWarehouseCredentialsForBinding']
                    >(async (projectUuid) =>
                        projectUuid === 'upstream-uuid' ? upstream : stored,
                    );
                    const getPreviewOwnsCredentials = vi.fn(async () => false);
                    const updateIf = vi.fn<
                        ProjectModel['updateWarehouseCredentialsIf']
                    >(async (_projectUuid, update) => {
                        const next = update(stored);
                        if (next) stored = next;
                        return next !== null;
                    });
                    Object.assign(f.projectModel, {
                        getWarehouseCredentialsForBinding: readBinding,
                        getPreviewOwnsCredentials,
                        updateWarehouseCredentialsIf: updateIf,
                    });
                    const repair = vi.spyOn(
                        f.service as unknown as {
                            repairStalePreviewSsoCredentials: ProjectService['repairStalePreviewSsoCredentials'];
                        },
                        'repairStalePreviewSsoCredentials',
                    );
                    const expected = {
                        ...stale,
                        keyfileContents: rejected
                            ? upstream.keyfileContents
                            : stale.keyfileContents,
                    };
                    await f.worker();
                    expect(adapterTest).toHaveBeenCalledExactlyOnceWith(
                        expect.objectContaining({
                            ...expected,
                            keyfileContents: {
                                ...expected.keyfileContents,
                                client_secret:
                                    lightdashConfigMock.auth.google
                                        .oauth2ClientSecret,
                            },
                        }),
                    );
                    expect(projectAdapterFromConfig).toHaveBeenCalledOnce();
                    expect(
                        vi.mocked(projectAdapterFromConfig).mock.calls[0][1]
                            .credentials,
                    ).toMatchObject({
                        ...expected,
                        keyfileContents: {
                            ...expected.keyfileContents,
                            client_secret:
                                lightdashConfigMock.auth.google
                                    .oauth2ClientSecret,
                        },
                    });
                    expect(disconnect).toHaveBeenCalledOnce();
                    expect(repair).toHaveBeenCalledExactlyOnceWith(
                        f.project.projectUuid,
                        stale,
                    );
                    expect(
                        f.projectModel.getSummary,
                    ).toHaveBeenCalledExactlyOnceWith(f.project.projectUuid);
                    expect(
                        getPreviewOwnsCredentials,
                    ).toHaveBeenCalledExactlyOnceWith(f.project.projectUuid);
                    expect(readBinding).toHaveBeenCalledWith('upstream-uuid', {
                        kind: 'original',
                    });
                    expect(checkRefreshToken.mock.calls).toEqual(
                        rejected
                            ? [
                                  [stale.keyfileContents],
                                  [upstream.keyfileContents],
                              ]
                            : [[stale.keyfileContents]],
                    );
                    expect(updateIf).toHaveBeenCalledTimes(rejected ? 1 : 0);
                    if (rejected) {
                        expect(updateIf).toHaveBeenCalledWith(
                            f.project.projectUuid,
                            expect.any(Function),
                            'token_sync',
                        );
                        const update = updateIf.mock.calls[0][1];
                        expect(update(stale)).toEqual(expected);
                        expect(update(upstream)).toBeNull();
                    }
                    expect(stored).toEqual(expected);
                    expect(
                        warehouseClientFromCredentials,
                    ).toHaveBeenCalledExactlyOnceWith(
                        expect.objectContaining({
                            ...expected,
                            keyfileContents: {
                                ...expected.keyfileContents,
                                client_secret:
                                    lightdashConfigMock.auth.google
                                        .oauth2ClientSecret,
                            },
                        }),
                        expect.any(Object),
                    );
                },
            );
        },
    );

    it('merges masked M2M secrets before form resolution and reloads saved secrets in the worker', async () => {
        const stored = {
            ...databricks(),
            refreshToken: undefined,
            oauthClientSecret: 'saved-client-secret',
        };
        const f = setup(stored);
        await f.service.updateAndScheduleAsyncWork(
            f.project.projectUuid,
            buildAccount(),
            {
                ...f.project,
                warehouseConnection: { ...stored, oauthClientSecret: '' },
            },
            RequestMethod.WEB_APP,
        );
        expect(
            exchangeDatabricksOAuthCredentials,
        ).toHaveBeenCalledExactlyOnceWith(
            'workspace.databricks.com',
            'project-client',
            'saved-client-secret',
        );
        expect(f.projectModel.update).toHaveBeenCalledWith(
            f.project.projectUuid,
            expect.objectContaining({
                warehouseConnection: expect.objectContaining({
                    token: 'exchanged-access',
                    oauthClientSecret: 'saved-client-secret',
                }),
            }),
            workerUser.userUuid,
        );
        f.project.warehouseConnection = {
            ...stored,
            token: 'reloaded-stale',
            refreshToken: 'reloaded-refresh',
        };
        await f.worker();
        expect(refreshDatabricksOAuthToken).toHaveBeenCalledExactlyOnceWith(
            'workspace.databricks.com',
            'project-client',
            'reloaded-refresh',
            'saved-client-secret',
        );
        expect(adapterTest).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({ token: 'refreshed-access' }),
        );
        expect(
            f.projectModel.rotateRefreshToken,
        ).toHaveBeenCalledExactlyOnceWith(
            f.project.projectUuid,
            'reloaded-refresh',
            'rotated-refresh',
            expect.anything(),
        );
    });
});

describe('strict personal overlay (agent-identity on)', () => {
    test('shape B: Databricks U2M row without a host is refused on query, compile and test-and-compile', async () => {
        const f = setup({
            ...databricks(DatabricksAuthenticationType.OAUTH_U2M),
            refreshToken: undefined,
        });
        vi.spyOn(f.service.featureFlagModel, 'get').mockImplementation(
            async ({ featureFlagId }) =>
                ({
                    enabled: featureFlagId === FeatureFlags.AgentIdentity,
                }) as never,
        );
        setUserFallback(f, '');
        await expect(f.worker()).rejects.toThrow('Reconnect your credentials');
        expect(refreshDatabricksOAuthToken).not.toHaveBeenCalled();
        expect(f.service.featureFlagModel.get).toHaveBeenCalledWith({
            featureFlagId: FeatureFlags.AgentIdentity,
            user: {
                organizationUuid: f.project.organizationUuid,
                userUuid: user.userUuid,
            },
        });
    });

    test('compile fallback keeps the legacy token selection with the flag off', async () => {
        const f = setup({
            ...databricks(DatabricksAuthenticationType.OAUTH_U2M),
            refreshToken: undefined,
        });
        setUserFallback(f, '');
        await f.worker();
        expect(
            f.userWarehouseCredentialsModel.findForProjectWithSecrets,
        ).toHaveBeenCalledWith(
            f.project.projectUuid,
            user.userUuid,
            WarehouseTypes.DATABRICKS,
            { strictPersonalOverlay: false },
        );
        expect(f.service.featureFlagModel.get).toHaveBeenCalledWith({
            featureFlagId: FeatureFlags.AgentIdentity,
            user: {
                organizationUuid: f.project.organizationUuid,
                userUuid: user.userUuid,
            },
        });
    });
});

describe('preview CLI credential refresh', () => {
    const incoming: CreatePostgresCredentials = {
        type: WarehouseTypes.POSTGRES,
        host: 'warehouse',
        port: 5432,
        dbname: 'analytics',
        schema: 'preview',
        user: 'developer',
        password: 'fresh-password',
    };
    const tunnel = {
        useSshTunnel: true,
        sshTunnelHost: 'bastion',
        sshTunnelPort: 22,
        sshTunnelUser: 'tunnel',
        sshTunnelPublicKey: 'organization-public-key',
    };
    const parent = {
        ...incoming,
        ...tunnel,
        password: 'parent-secret',
        sshTunnelPrivateKey: 'parent-private-key',
    };
    const refresh = (
        f: ReturnType<typeof setup>,
        method = RequestMethod.CLI,
        connection: CreateWarehouseCredentials = incoming,
    ) =>
        f.service.updateAndScheduleAsyncWork(
            f.project.projectUuid,
            buildAccount(),
            {
                name: f.project.name,
                dbtConnection: f.project.dbtConnection,
                dbtVersion: f.project.dbtVersion,
                warehouseConnection: connection,
            },
            method,
        );
    const saved = (f: ReturnType<typeof setup>) =>
        f.projectModel.update.mock.calls[0]?.[1]?.warehouseConnection;

    test.each([RequestMethod.CLI, RequestMethod.CLI_CI])(
        '%s heals a missing inherited tunnel with fresh credentials',
        async (method) => {
            const f = setup(incoming, { preview: true });
            f.projectModel.getWarehouseCredentialsForBinding.mockResolvedValue(
                parent,
            );
            await refresh(f, method);
            // Same parent destination and public key: destination-bound inheritance carries the parent key.
            expect(saved(f)).toMatchObject({
                ...incoming,
                ...tunnel,
                sshTunnelPrivateKey: 'parent-private-key',
            });
        },
    );
    test('keeps an inherited tunnel on repeated refresh', async () => {
        const f = setup({ ...incoming, ...tunnel }, { preview: true });
        f.projectModel.getWarehouseCredentialsForBinding.mockResolvedValue(
            parent,
        );
        await refresh(f);
        expect(saved(f)).toMatchObject({ ...incoming, ...tunnel });
    });
    test('keeps the preview own tunnel', async () => {
        const custom = {
            ...tunnel,
            sshTunnelHost: 'preview-bastion',
            sshTunnelUser: 'preview-user',
            sshTunnelPublicKey: 'preview-public-key',
        };
        const f = setup({ ...incoming, ...custom }, { preview: true });
        f.projectModel.getWarehouseCredentialsForBinding.mockResolvedValue(
            parent,
        );
        await refresh(f);
        expect(saved(f)).toMatchObject({ ...incoming, ...custom });
    });
    test('keeps an explicit saved tunnel opt-out', async () => {
        const f = setup(
            { ...incoming, useSshTunnel: false },
            { preview: true },
        );
        f.projectModel.getWarehouseCredentialsForBinding.mockResolvedValue(
            parent,
        );
        await refresh(f);
        expect(saved(f)).toMatchObject({ ...incoming, useSshTunnel: false });
    });
    test('does not copy parent database secrets or a private key without an owned public key', async () => {
        const f = setup(incoming, { preview: true });
        f.projectModel.getWarehouseCredentialsForBinding.mockResolvedValue({
            ...parent,
            sshTunnelPublicKey: ' ',
        });
        await expect(refresh(f)).rejects.toThrow('no public key');
        expect(f.projectModel.update).not.toHaveBeenCalled();
    });
    test('keeps fresh AWS session credentials and excludes parent secrets', async () => {
        const iam = {
            type: WarehouseTypes.REDSHIFT,
            host: 'redshift',
            port: 5439,
            dbname: 'analytics',
            schema: 'preview',
            user: 'developer',
            authenticationType: RedshiftAuthenticationType.IAM,
            region: 'eu-west-1',
            clusterIdentifier: 'cluster',
            accessKeyId: 'fresh-key',
            secretAccessKey: 'fresh-secret',
            sessionToken: 'fresh-session',
        } as const;
        const f = setup(iam, { preview: true });
        f.projectModel.getWarehouseCredentialsForBinding.mockResolvedValue({
            ...iam,
            ...tunnel,
            password: 'parent-password',
            accessKeyId: 'parent-key',
            secretAccessKey: 'parent-secret',
            sessionToken: 'parent-session',
            sshTunnelPrivateKey: 'parent-private-key',
        });
        await f.service.updateAndScheduleAsyncWork(
            f.project.projectUuid,
            buildAccount(),
            {
                name: f.project.name,
                dbtConnection: f.project.dbtConnection,
                dbtVersion: f.project.dbtVersion,
                warehouseConnection: iam,
            },
            RequestMethod.CLI_CI,
        );
        expect(saved(f)).toMatchObject({
            // Same parent destination and public key: destination-bound inheritance carries the parent key.
            ...iam,
            ...tunnel,
            sshTunnelPrivateKey: 'parent-private-key',
        });
        expect(saved(f)).not.toHaveProperty('password');
    });
    test('keeps Snowflake without SSH fields unchanged', async () => {
        const credentials = {
            ...snowflake(),
            authenticationType: SnowflakeAuthenticationType.PASSWORD,
            user: 'developer',
            password: 'fresh-password',
            refreshToken: undefined,
        };
        const f = setup(credentials, { preview: true });
        await f.service.updateAndScheduleAsyncWork(
            f.project.projectUuid,
            buildAccount(),
            {
                name: f.project.name,
                dbtConnection: f.project.dbtConnection,
                dbtVersion: f.project.dbtVersion,
                warehouseConnection: credentials,
            },
            RequestMethod.CLI,
        );
        expect(saved(f)).toMatchObject(credentials);
        expect(saved(f)).not.toHaveProperty('sshTunnelHost');
    });
    describe('Snowflake preview on a different warehouse than its parent', () => {
        const developer = {
            ...snowflake(),
            authenticationType: SnowflakeAuthenticationType.PASSWORD,
            user: 'developer',
            password: 'fresh-password',
            refreshToken: undefined,
            warehouse: 'DEV_WH',
        };
        const parentPolicy = {
            ...snowflake(),
            warehouse: 'PROD_WH',
            requireUserCredentials: true,
        };
        const refreshDeveloper = async (flagEnabled: boolean) => {
            const f = setup(developer, { preview: true });
            f.projectModel.getWarehouseCredentialsForBinding.mockResolvedValue(
                parentPolicy,
            );
            f.featureFlagModel.get.mockImplementation(
                async ({ featureFlagId }) => ({
                    enabled:
                        flagEnabled &&
                        featureFlagId ===
                            FeatureFlags.PreviewInheritsAcrossWarehouses,
                }),
            );
            await refresh(f, RequestMethod.CLI, developer);
            return f;
        };

        test('does not require user credentials by default', async () => {
            const f = await refreshDeveloper(false);
            expect(saved(f)).toMatchObject(developer);
            expect(saved(f)?.requireUserCredentials).not.toBe(true);
        });

        test('requires user credentials when the organization inherits across warehouses', async () => {
            const f = await refreshDeveloper(true);
            expect(saved(f)).toMatchObject({
                ...developer,
                requireUserCredentials: true,
            });
            expect(f.featureFlagModel.get).toHaveBeenCalledWith({
                user: { organizationUuid: f.project.organizationUuid },
                featureFlagId: FeatureFlags.PreviewInheritsAcrossWarehouses,
            });
        });
    });
    test('preserves the saved tunnel if the upstream credentials are gone', async () => {
        const f = setup({ ...incoming, ...tunnel }, { preview: true });
        f.projectModel.getWarehouseCredentialsForBinding.mockRejectedValue(
            new NotFoundError('gone'),
        );
        await refresh(f);
        expect(saved(f)).toMatchObject({ ...incoming, ...tunnel });
    });
    test('incoming explicit opt-out wins over saved and upstream settings', async () => {
        const f = setup({ ...incoming, ...tunnel }, { preview: true });
        await refresh(f, RequestMethod.CLI, {
            ...incoming,
            useSshTunnel: false,
        });
        expect(saved(f)).toMatchObject({ useSshTunnel: false });
    });
    test('keeps a parent without a tunnel unchanged', async () => {
        const f = setup(incoming, { preview: true });
        await refresh(f);
        expect(saved(f)).toMatchObject(incoming);
        expect(saved(f)).not.toHaveProperty('sshTunnelHost');
    });
    test.each([RequestMethod.WEB_APP, RequestMethod.BACKEND])(
        '%s does not inherit settings',
        async (method) => {
            const f = setup({ ...incoming, ...tunnel }, { preview: true });
            f.projectModel.getWarehouseCredentialsForBinding.mockResolvedValue(
                parent,
            );
            await refresh(f, method);
            expect(saved(f)).not.toHaveProperty('sshTunnelHost');
        },
    );
    test('does not inherit settings on a non-preview', async () => {
        const f = setup({ ...incoming, ...tunnel });
        await refresh(f);
        expect(saved(f)).not.toHaveProperty('sshTunnelHost');
    });
});

describe.each([
    {
        name: 'Postgres',
        incoming: {
            type: WarehouseTypes.POSTGRES,
            host: 'warehouse',
            port: 5432,
            dbname: 'analytics',
            schema: 'preview',
            user: 'developer',
            password: 'fresh-password',
        } satisfies CreatePostgresCredentials,
    },
    {
        name: 'Redshift IAM',
        incoming: {
            type: WarehouseTypes.REDSHIFT,
            host: 'redshift',
            port: 5439,
            dbname: 'analytics',
            schema: 'preview',
            user: 'developer',
            authenticationType: RedshiftAuthenticationType.IAM,
            region: 'eu-west-1',
            clusterIdentifier: 'cluster',
            accessKeyId: 'fresh-key',
            secretAccessKey: 'fresh-secret',
            sessionToken: 'fresh-session',
        } satisfies CreateRedshiftCredentials,
    },
])('preview CLI refresh of a $name SSH tunnel', ({ incoming }) => {
    const tunnel = {
        useSshTunnel: true,
        sshTunnelHost: 'bastion',
        sshTunnelPort: 22,
        sshTunnelUser: 'tunnel',
        sshTunnelPublicKey: 'organization-public-key',
    };
    const parent = {
        ...incoming,
        ...tunnel,
        password: 'parent-password',
        accessKeyId: 'parent-key',
        secretAccessKey: 'parent-secret',
        sessionToken: 'parent-session',
        sshTunnelPrivateKey: 'parent-private-key',
    } as CreateWarehouseCredentials;
    const build = (
        previewConnection: CreateWarehouseCredentials,
        keyPair: 'owned' | 'legacy' | 'pasted' = 'pasted',
    ) => {
        const f = setup(previewConnection, { preview: true });
        f.projectModel.getWarehouseCredentialsForBinding.mockResolvedValue(
            parent,
        );
        if (keyPair === 'legacy') {
            f.sshKeyPairModel.find.mockResolvedValue({
                publicKey: tunnel.sshTunnelPublicKey,
                organizationUuid: null,
                privateKey: 'legacy-pair-private-key',
            });
        }
        if (keyPair === 'pasted') {
            f.sshKeyPairModel.find.mockResolvedValue(null);
        }
        return f;
    };
    const refresh = (
        f: ReturnType<typeof setup>,
        connection: CreateWarehouseCredentials = incoming,
    ) =>
        f.service.updateAndScheduleAsyncWork(
            f.project.projectUuid,
            buildAccount(),
            {
                name: f.project.name,
                dbtConnection: f.project.dbtConnection,
                dbtVersion: f.project.dbtVersion,
                warehouseConnection: connection,
            },
            RequestMethod.CLI,
        );
    const saved = (f: ReturnType<typeof setup>, call = 0) =>
        f.projectModel.update.mock.calls[call]?.[1]?.warehouseConnection;
    const expectNoParentSecrets = (value: unknown) =>
        expect(JSON.stringify(value ?? null)).not.toMatch(
            /parent-(password|key|secret|session)"/,
        );
    const expectUnknownKey = async (f: ReturnType<typeof setup>) => {
        await expect(refresh(f)).rejects.toMatchObject({
            statusCode: 400,
            message: SSH_TUNNEL_KEY_UNKNOWN_MESSAGE,
        });
        expect(f.projectModel.update).not.toHaveBeenCalled();
    };

    test('carries the parent key for the inherited public key without a key-pair lookup', async () => {
        const f = build(incoming, 'owned');
        await refresh(f);
        expect(saved(f)).toMatchObject({
            ...incoming,
            ...tunnel,
            sshTunnelPrivateKey: 'parent-private-key',
        });
        expect(f.sshKeyPairModel.find).not.toHaveBeenCalled();
        expectNoParentSecrets(saved(f));
    });
    test.each(['legacy', 'pasted'] as const)(
        'refreshes a %s key through the carried parent key',
        async (keyPair) => {
            const f = build(incoming, keyPair);
            await refresh(f);
            expect(saved(f)).toMatchObject({
                ...tunnel,
                sshTunnelPrivateKey: 'parent-private-key',
            });
            expectNoParentSecrets(saved(f));
        },
    );
    test('does not inherit from an upstream in another organisation', async () => {
        const f = build(incoming, 'legacy');
        f.projectModel.getSummary.mockResolvedValue({
            ...f.project,
            organizationUuid: 'other-organisation',
        });
        await expectUnknownKey(f);
        expect(f.projectModel.getSummary).toHaveBeenCalledWith('upstream');
        expect(f.sshKeyPairModel.find).toHaveBeenCalled();
    });
    test('does not inherit when the parent regenerated its key', async () => {
        const f = build({
            ...incoming,
            ...tunnel,
            sshTunnelPublicKey: 'previous-public-key',
        });
        await expectUnknownKey(f);
        expect(f.sshKeyPairModel.find).toHaveBeenCalledWith(
            'previous-public-key',
        );
    });
    test.each([
        [
            'a changed tunnel host',
            { sshTunnelHost: 'other-bastion' },
            undefined,
        ],
        ['a changed tunnel port', { sshTunnelPort: 2222 }, undefined],
        ['a changed tunnel user', { sshTunnelUser: 'other-user' }, undefined],
        ['a changed warehouse host', {}, { host: 'moved-warehouse' }],
        ['a changed warehouse port', {}, { port: 6543 }],
    ])(
        'does not carry the parent key to %s',
        async (_case, previewPatch, payloadPatch) => {
            const f = build({
                ...incoming,
                ...tunnel,
                ...previewPatch,
            } as CreateWarehouseCredentials);
            await expect(
                refresh(f, {
                    ...incoming,
                    ...payloadPatch,
                } as CreateWarehouseCredentials),
            ).rejects.toMatchObject({
                statusCode: 400,
                message: SSH_TUNNEL_KEY_UNKNOWN_MESSAGE,
            });
            expect(f.projectModel.update).not.toHaveBeenCalled();
        },
    );
    test('carries the parent key across canonical destination differences', async () => {
        const f = build({ ...incoming, ...tunnel, sshTunnelPort: 22 });
        const { sshTunnelPort, ...parentWithoutPort } = parent as {
            sshTunnelPort?: number;
        } & CreateWarehouseCredentials;
        f.projectModel.getWarehouseCredentialsForBinding.mockResolvedValue({
            ...parentWithoutPort,
            host: `${incoming.host.toUpperCase()}.`,
        } as CreateWarehouseCredentials);
        await refresh(f);
        expect(saved(f)).toMatchObject({
            host: incoming.host,
            sshTunnelPrivateKey: 'parent-private-key',
        });
        expectNoParentSecrets(saved(f));
    });
    test('keeps the preview own saved private key', async () => {
        const f = build({
            ...incoming,
            ...tunnel,
            sshTunnelPrivateKey: 'preview-private-key',
        } as CreateWarehouseCredentials);
        await refresh(f);
        expect(saved(f)).toMatchObject({
            ...tunnel,
            sshTunnelPrivateKey: 'preview-private-key',
        });
    });
    test('keeps the preview own tunnel host and its saved key', async () => {
        const f = build({
            ...incoming,
            ...tunnel,
            sshTunnelHost: 'preview-bastion',
            sshTunnelPrivateKey: 'preview-private-key',
        } as CreateWarehouseCredentials);
        await refresh(f);
        expect(saved(f)).toMatchObject({
            sshTunnelHost: 'preview-bastion',
            sshTunnelPrivateKey: 'preview-private-key',
        });
        expectNoParentSecrets(saved(f));
    });
    test('gives a preview with its own tunnel host no parent key', async () => {
        const f = build({
            ...incoming,
            ...tunnel,
            sshTunnelHost: 'preview-bastion',
        });
        await expectUnknownKey(f);
    });
    test('copies nothing when the preview opts out of the tunnel', async () => {
        const f = build({ ...incoming, useSshTunnel: false });
        await refresh(f);
        expect(saved(f)).toMatchObject({ useSshTunnel: false });
        expect(saved(f)).not.toHaveProperty('sshTunnelPrivateKey');
        expectNoParentSecrets(saved(f));
    });
    test('copies nothing when the parent does not use the tunnel', async () => {
        const f = build({ ...incoming, ...tunnel });
        f.projectModel.getWarehouseCredentialsForBinding.mockResolvedValue({
            ...parent,
            useSshTunnel: false,
        } as CreateWarehouseCredentials);
        await expectUnknownKey(f);
    });
    test('keeps working across consecutive credential-only refreshes', async () => {
        const f = build(incoming);
        await refresh(f);
        expect(saved(f, 0)).toMatchObject({
            sshTunnelPrivateKey: 'parent-private-key',
        });
        f.project.warehouseConnection = saved(
            f,
            0,
        ) as CreateWarehouseCredentials;
        await refresh(f);
        expect(saved(f, 1)).toMatchObject({
            ...tunnel,
            sshTunnelPrivateKey: 'parent-private-key',
        });
        expectNoParentSecrets(saved(f, 1));
    });
});

describe.each([
    {
        name: 'Postgres',
        incoming: {
            type: WarehouseTypes.POSTGRES,
            host: 'warehouse',
            port: 5432,
            dbname: 'analytics',
            schema: 'preview',
            user: 'developer',
            password: 'fresh-password',
        } satisfies CreatePostgresCredentials,
    },
    {
        name: 'Redshift IAM',
        incoming: {
            type: WarehouseTypes.REDSHIFT,
            host: 'redshift',
            port: 5439,
            dbname: 'analytics',
            schema: 'preview',
            user: 'developer',
            authenticationType: RedshiftAuthenticationType.IAM,
            region: 'eu-west-1',
            clusterIdentifier: 'cluster',
            accessKeyId: 'fresh-key',
            secretAccessKey: 'fresh-secret',
            sessionToken: 'fresh-session',
        } satisfies CreateRedshiftCredentials,
    },
])('preview CLI creation under a $name SSH tunnel parent', ({ incoming }) => {
    const tunnel = {
        useSshTunnel: true,
        sshTunnelHost: 'bastion',
        sshTunnelPort: 22,
        sshTunnelUser: 'tunnel',
        sshTunnelPublicKey: 'organization-public-key',
    };
    const parent = {
        ...incoming,
        ...tunnel,
        password: 'parent-password',
        accessKeyId: 'parent-key',
        secretAccessKey: 'parent-secret',
        sessionToken: 'parent-session',
        sshTunnelPrivateKey: 'parent-private-key',
    } as CreateWarehouseCredentials;
    const persistStop = new Error('stop after preview persistence');
    const build = (keyPair: 'owned' | 'legacy' | 'pasted' = 'pasted') => {
        const f = setup(parent, { preview: true });
        if (keyPair === 'legacy') {
            f.sshKeyPairModel.find.mockResolvedValue({
                publicKey: tunnel.sshTunnelPublicKey,
                organizationUuid: null,
                privateKey: 'legacy-pair-private-key',
            });
        }
        if (keyPair === 'pasted') {
            f.sshKeyPairModel.find.mockResolvedValue(null);
        }
        const persist = vi.fn(async (..._args: unknown[]) => {
            throw persistStop;
        });
        Object.assign(f.projectModel, {
            createWithOptionalCredentials: persist,
        });
        vi.spyOn(
            f.service as unknown as {
                validateProjectCreationPermissions: () => Promise<boolean>;
            },
            'validateProjectCreationPermissions',
        ).mockResolvedValue(true);
        vi.spyOn(f.service, 'getPreviewExpiresAt').mockResolvedValue(null);
        return { f, persist };
    };
    const create = (
        f: ReturnType<typeof setup>,
        data: Partial<CreateProjectOptionalCredentials> = {
            warehouseConnection: incoming,
        },
    ) =>
        f.service.createWithoutCompile(
            workerUser,
            {
                name: 'Preview',
                type: ProjectType.PREVIEW,
                upstreamProjectUuid: 'upstream',
                dbtConnection: { type: DbtProjectType.NONE },
                dbtVersion: f.project.dbtVersion,
                ...data,
            } as CreateProjectOptionalCredentials,
            RequestMethod.CLI,
        );
    const persisted = (persist: ReturnType<typeof build>['persist']) =>
        (
            persist.mock.calls[0]?.[2] as
                | { warehouseConnection?: CreateWarehouseCredentials }
                | undefined
        )?.warehouseConnection;
    const expectNoParentSecrets = (value: unknown) =>
        expect(JSON.stringify(value ?? null)).not.toMatch(
            /parent-(password|key|secret|session)"/,
        );

    test('carries the parent key for the inherited public key without a key-pair lookup', async () => {
        const { f, persist } = build('owned');
        await expect(create(f)).rejects.toThrow(persistStop);
        expect(persisted(persist)).toMatchObject({
            ...incoming,
            ...tunnel,
            sshTunnelPrivateKey: 'parent-private-key',
        });
        expect(f.sshKeyPairModel.find).not.toHaveBeenCalled();
        expectNoParentSecrets(persisted(persist));
    });
    test.each(['legacy', 'pasted'] as const)(
        'creates a preview from a %s key through the carried parent key',
        async (keyPair) => {
            const { f, persist } = build(keyPair);
            await expect(create(f)).rejects.toThrow(persistStop);
            expect(persisted(persist)).toMatchObject({
                ...tunnel,
                sshTunnelPrivateKey: 'parent-private-key',
            });
            expectNoParentSecrets(persisted(persist));
        },
    );
    test('does not inherit from an upstream in another organisation', async () => {
        const { f, persist } = build('legacy');
        f.projectModel.getSummary.mockResolvedValue({
            ...f.project,
            organizationUuid: 'other-organisation',
        });
        await expect(create(f)).rejects.toMatchObject({
            statusCode: 400,
            message: SSH_TUNNEL_KEY_UNKNOWN_MESSAGE,
        });
        expect(persist).not.toHaveBeenCalled();
    });
    test.each([
        ['a changed warehouse host', { host: 'moved-warehouse' }],
        ['a changed warehouse port', { port: 6543 }],
        ['a changed tunnel host', { sshTunnelHost: 'other-bastion' }],
        ['a changed tunnel port', { sshTunnelPort: 2222 }],
        ['a changed tunnel user', { sshTunnelUser: 'other-user' }],
        ['a different public key', { sshTunnelPublicKey: 'other-public-key' }],
    ])('does not carry the parent key to %s', async (_case, patch) => {
        const { f, persist } = build('pasted');
        await expect(
            create(f, {
                warehouseConnection: {
                    ...incoming,
                    ...patch,
                } as CreateWarehouseCredentials,
            }),
        ).rejects.toMatchObject({
            statusCode: 400,
            message: SSH_TUNNEL_KEY_UNKNOWN_MESSAGE,
        });
        expect(persist).not.toHaveBeenCalled();
    });
    test('copies the parent connection with its key under --no-warehouse-credentials', async () => {
        const { f, persist } = build('pasted');
        await expect(
            create(f, {
                warehouseConnection: undefined,
                copyWarehouseConnectionFromUpstreamProject: true,
            }),
        ).rejects.toThrow(persistStop);
        expect(persisted(persist)).toMatchObject({
            ...tunnel,
            sshTunnelPrivateKey: 'parent-private-key',
        });
        expect(f.sshKeyPairModel.find).not.toHaveBeenCalled();
    });
    test('does not inherit when the upstream project is gone', async () => {
        const { f, persist } = build('legacy');
        f.projectModel.getSummary.mockRejectedValue(
            new NotFoundError('upstream not found'),
        );
        await expect(create(f)).rejects.toMatchObject({
            statusCode: 400,
            message: SSH_TUNNEL_KEY_UNKNOWN_MESSAGE,
        });
        expect(persist).not.toHaveBeenCalled();
    });
    test('keeps a private key the preview sends itself', async () => {
        const { f, persist } = build('pasted');
        await expect(
            create(f, {
                warehouseConnection: {
                    ...incoming,
                    ...tunnel,
                    sshTunnelPrivateKey: 'preview-private-key',
                } as CreateWarehouseCredentials,
            }),
        ).rejects.toThrow(persistStop);
        expect(persisted(persist)).toMatchObject({
            sshTunnelPrivateKey: 'preview-private-key',
        });
        expectNoParentSecrets(persisted(persist));
    });
    test('copies nothing when the preview opts out of the tunnel', async () => {
        const { f, persist } = build('pasted');
        await expect(
            create(f, {
                warehouseConnection: {
                    ...incoming,
                    useSshTunnel: false,
                } as CreateWarehouseCredentials,
            }),
        ).rejects.toThrow(persistStop);
        expect(persisted(persist)).toMatchObject({ useSshTunnel: false });
        expect(persisted(persist)).not.toHaveProperty('sshTunnelPrivateKey');
        expectNoParentSecrets(persisted(persist));
    });
    test('copies nothing when the parent does not use the tunnel', async () => {
        const { f, persist } = build('pasted');
        f.projectModel.getWarehouseCredentialsForBinding.mockResolvedValue({
            ...parent,
            useSshTunnel: false,
        } as CreateWarehouseCredentials);
        await expect(create(f)).rejects.toThrow(persistStop);
        expect(persisted(persist)).toMatchObject({ useSshTunnel: false });
        expect(persisted(persist)).not.toHaveProperty('sshTunnelPrivateKey');
        expectNoParentSecrets(persisted(persist));
    });
    test('keeps the inherited key out of the response and the logs', async () => {
        const { f } = build('pasted');
        const { logger } = f.service as unknown as {
            logger: Record<string, (...args: unknown[]) => unknown>;
        };
        const levels = ['error', 'warn', 'info', 'debug', 'log'] as const;
        const logged = [
            ...levels.map((level) => vi.spyOn(logger, level)),
            ...levels.map((level) => vi.spyOn(console, level)),
        ];
        const stubbed = [
            'copyConnectionsFromMultiUpstream',
            'copyPreviewDbtSources',
            'recordPreviewCredentialOwnership',
            'trackProjectCreated',
            'runPostProjectCreationProvisioning',
            'copyUserAccessOnPreview',
        ].map((method) =>
            vi
                .spyOn(
                    f.service as unknown as Record<string, () => Promise<null>>,
                    method,
                )
                .mockResolvedValue(null),
        );
        const persist = vi.fn(async (..._args: unknown[]) => 'preview-uuid');
        const { warehouseConnection: _secret, ...publicProject } = f.project;
        Object.assign(f.projectModel, {
            createWithOptionalCredentials: persist,
            get: vi.fn(async () => publicProject),
        });
        try {
            const response = await create(f, {
                warehouseConnection: incoming,
                copyContent: false,
            });
            expect(
                (
                    persist.mock.calls[0]?.[2] as {
                        warehouseConnection?: CreateWarehouseCredentials;
                    }
                ).warehouseConnection,
            ).toMatchObject({ sshTunnelPrivateKey: 'parent-private-key' });
            expect(JSON.stringify(response)).not.toContain(
                'parent-private-key',
            );
            for (const spy of logged) {
                expect(JSON.stringify(spy.mock.calls)).not.toContain(
                    'parent-private-key',
                );
            }
        } finally {
            [...logged, ...stubbed].forEach((spy) => spy.mockRestore());
        }
    });
});

describe('preview CLI creation field provenance under an SSH tunnel parent', () => {
    const tunnel = {
        useSshTunnel: true,
        sshTunnelHost: 'bastion',
        sshTunnelPort: 22,
        sshTunnelUser: 'tunnel',
        sshTunnelPublicKey: 'organization-public-key',
    };
    const postgresProfile: CreatePostgresCredentials = {
        type: WarehouseTypes.POSTGRES,
        host: 'warehouse',
        port: 5432,
        user: 'developer',
        password: 'fresh-password',
        dbname: 'preview_db',
        schema: 'dbt_developer',
        keepalivesIdle: 30,
        searchPath: 'dbt_developer',
        role: 'developer_role',
        sslmode: 'require',
    };
    const postgresParent = {
        type: WarehouseTypes.POSTGRES,
        host: 'warehouse',
        port: 5432,
        user: 'service_user',
        password: 'parent-password',
        dbname: 'analytics',
        schema: 'analytics',
        keepalivesIdle: 0,
        searchPath: 'analytics',
        role: 'service_role',
        sslmode: 'verify-full',
        sslrootcert: 'parent-root-cert',
        sslcert: 'parent-client-cert',
        sslkey: 'parent-client-key',
        threads: 8,
        timeoutSeconds: 300,
        dataTimezone: 'Europe/London',
        requireUserCredentials: true,
        ...tunnel,
        sshTunnelPrivateKey: 'parent-private-key',
    } satisfies CreatePostgresCredentials;
    const redshiftIamProfile: CreateRedshiftCredentials = {
        type: WarehouseTypes.REDSHIFT,
        host: 'redshift',
        port: 5439,
        user: 'developer',
        dbname: 'preview_db',
        schema: 'dbt_developer',
        sslmode: 'require',
        authenticationType: RedshiftAuthenticationType.IAM,
        region: 'eu-west-1',
        isServerless: false,
        clusterIdentifier: 'dev-cluster',
        accessKeyId: 'fresh-key',
        secretAccessKey: 'fresh-secret',
        sessionToken: 'fresh-session',
    };
    const redshiftIamParent = {
        type: WarehouseTypes.REDSHIFT,
        host: 'redshift',
        port: 5439,
        user: 'service_user',
        password: 'parent-password',
        dbname: 'analytics',
        schema: 'analytics',
        sslmode: 'verify-full',
        authenticationType: RedshiftAuthenticationType.IAM,
        region: 'us-east-1',
        isServerless: false,
        clusterIdentifier: 'parent-cluster',
        dbGroups: ['analysts'],
        autoCreate: true,
        accessKeyId: 'parent-key',
        secretAccessKey: 'parent-secret',
        sessionToken: 'parent-session',
        assumeRoleArn: 'arn:aws:iam::000000000000:role/parent-role',
        assumeRoleExternalId: 'parent-external-id',
        ra3Node: true,
        threads: 4,
        timeoutSeconds: 300,
        ...tunnel,
        sshTunnelPrivateKey: 'parent-private-key',
    } satisfies CreateRedshiftCredentials;
    const build = (parent: CreateWarehouseCredentials) => {
        const f = setup(parent, { preview: true });
        f.sshKeyPairModel.find.mockResolvedValue(null);
        const persist = vi.fn(async (..._args: unknown[]) => {
            throw createStop;
        });
        Object.assign(f.projectModel, {
            createWithOptionalCredentials: persist,
        });
        vi.spyOn(
            f.service as unknown as {
                validateProjectCreationPermissions: () => Promise<boolean>;
            },
            'validateProjectCreationPermissions',
        ).mockResolvedValue(true);
        vi.spyOn(f.service, 'getPreviewExpiresAt').mockResolvedValue(null);
        return { f, persist };
    };
    const create = (
        f: ReturnType<typeof setup>,
        warehouseConnection: CreateWarehouseCredentials,
    ) =>
        f.service.createWithoutCompile(
            workerUser,
            {
                name: 'Preview',
                type: ProjectType.PREVIEW,
                upstreamProjectUuid: 'upstream',
                dbtConnection: { type: DbtProjectType.NONE },
                dbtVersion: f.project.dbtVersion,
                warehouseConnection,
            },
            RequestMethod.CLI,
        );
    const persisted = (persist: ReturnType<typeof build>['persist']) =>
        (
            persist.mock.calls[0]?.[2] as
                | { warehouseConnection?: CreateWarehouseCredentials }
                | undefined
        )?.warehouseConnection;

    test('Postgres: profile auth and settings win, parent secrets stay out, only the tunnel key is restored', async () => {
        const { f, persist } = build(postgresParent);
        await expect(create(f, postgresProfile)).rejects.toBe(createStop);
        expect(persisted(persist)).toEqual({
            ...postgresProfile,
            threads: 8,
            timeoutSeconds: 300,
            dataTimezone: 'Europe/London',
            requireUserCredentials: true,
            ...tunnel,
            sshTunnelPrivateKey: 'parent-private-key',
        });
    });
    test('Redshift IAM: profile AWS identity wins, parent AWS secrets and role stay out, only the tunnel key is restored', async () => {
        const { f, persist } = build(redshiftIamParent);
        await expect(create(f, redshiftIamProfile)).rejects.toBe(createStop);
        expect(persisted(persist)).toEqual({
            ...redshiftIamProfile,
            dbGroups: ['analysts'],
            autoCreate: true,
            ra3Node: true,
            threads: 4,
            timeoutSeconds: 300,
            ...tunnel,
            sshTunnelPrivateKey: 'parent-private-key',
        });
    });
    test('Redshift password profile under an IAM parent keeps password auth and gets no parent AWS secret or role', async () => {
        const { f, persist } = build(redshiftIamParent);
        const passwordProfile: CreateRedshiftCredentials = {
            type: WarehouseTypes.REDSHIFT,
            host: 'redshift',
            port: 5439,
            user: 'developer',
            password: 'fresh-password',
            dbname: 'preview_db',
            schema: 'dbt_developer',
            sslmode: 'require',
        };
        await expect(create(f, passwordProfile)).rejects.toBe(createStop);
        expect(persisted(persist)).toEqual({
            ...passwordProfile,
            region: 'us-east-1',
            isServerless: false,
            clusterIdentifier: 'parent-cluster',
            dbGroups: ['analysts'],
            autoCreate: true,
            ra3Node: true,
            threads: 4,
            timeoutSeconds: 300,
            ...tunnel,
            sshTunnelPrivateKey: 'parent-private-key',
        });
        expect(persisted(persist)).not.toHaveProperty('authenticationType');
    });
    test.each([
        ['an empty', ''],
        ['a null', null],
    ])(
        'treats %s private key from the request as absent',
        async (_case, sshTunnelPrivateKey) => {
            const { f, persist } = build(postgresParent);
            await expect(
                create(f, {
                    ...postgresProfile,
                    sshTunnelPrivateKey,
                } as unknown as CreateWarehouseCredentials),
            ).rejects.toBe(createStop);
            expect(persisted(persist)).toMatchObject({
                ...tunnel,
                sshTunnelPrivateKey: 'parent-private-key',
            });
        },
    );
    test.each([
        ['an empty', ''],
        ['a null', null],
    ])(
        'refuses %s public key from the request and restores no key',
        async (_case, sshTunnelPublicKey) => {
            const { f, persist } = build(postgresParent);
            await expect(
                create(f, {
                    ...postgresProfile,
                    sshTunnelPublicKey,
                } as unknown as CreateWarehouseCredentials),
            ).rejects.toMatchObject({
                statusCode: 400,
                message: SSH_TUNNEL_KEY_MISSING_MESSAGE,
            });
            expect(persist).not.toHaveBeenCalled();
        },
    );
});
