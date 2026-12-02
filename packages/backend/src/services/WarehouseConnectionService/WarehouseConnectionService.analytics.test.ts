import { Ability } from '@casl/ability';
import {
    BigqueryAuthenticationType,
    ConflictError,
    DuckdbConnectionType,
    FeatureFlags,
    ForbiddenError,
    ParameterError,
    ProjectType,
    RedshiftAuthenticationType,
    RequestMethod,
    SnowflakeAuthenticationType,
    WarehouseTypes,
    type CreateBigqueryCredentials,
    type CreatePostgresCredentials,
    type CreateRedshiftCredentials,
    type CreateSnowflakeCredentials,
    type CreateTrinoCredentials,
    type PossibleAbilities,
    type ProjectSummary,
    type WarehouseConnection,
} from '@lightdash/common';
import { describe, expect, it, vi } from 'vitest';
import { type LightdashAnalytics } from '../../analytics/LightdashAnalytics';
import { fromSession } from '../../auth/account/account';
import { defaultSessionUser } from '../../auth/account/account.mock';
import { type ProjectModel } from '../../models/ProjectModel/ProjectModel';
import { type UserWarehouseCredentialsModel } from '../../models/UserWarehouseCredentials/UserWarehouseCredentialsModel';
import { type WarehouseConnectionModel } from '../../models/WarehouseConnectionModel/WarehouseConnectionModel';
import { type FeatureFlagService } from '../FeatureFlag/FeatureFlagService';
import { type LicenseService } from '../LicenseService/LicenseService';
import { SSH_TUNNEL_KEY_UNKNOWN_MESSAGE } from '../WarehouseClientFactory/resolvers/SshTunnelCredentialResolver';
import { WarehouseConnectionBindingService } from '../WarehouseConnectionBindingService/WarehouseConnectionBindingService';
import { credentialRedactionCases } from './credentialRedactionFixtures.mock';
import { warehouseConnectionCredentials } from './warehouseConnectionFixtures.mock';
import {
    SINGLE_CONNECTION_RENAME_IN_MULTI_MODE_MESSAGE,
    WarehouseConnectionService,
} from './WarehouseConnectionService';

const projectUuid = 'project-uuid';
const organizationUuid = 'organization-uuid';
const primaryUuid = 'primary-uuid';
const extraUuid = 'extra-uuid';

const account = fromSession(
    {
        ...defaultSessionUser,
        organizationUuid,
        ability: new Ability<PossibleAbilities>([
            { subject: 'Project', action: 'manage' },
        ]),
    },
    'session-cookie',
);

const project = {
    projectUuid,
    organizationUuid,
    connectionMode: 'multi' as const,
    originalWarehouseType: WarehouseTypes.POSTGRES,
};

const summary = {
    projectUuid,
    organizationUuid,
    name: 'Project',
    provisioningSource: null,
    type: ProjectType.DEFAULT,
} as ProjectSummary;

const connection = (
    warehouseConnectionUuid: string,
    isOriginal: boolean,
): WarehouseConnection => ({
    warehouseConnectionUuid,
    projectUuid,
    name: isOriginal ? 'Primary' : 'Extra',
    isOriginal,
    warehouseType: WarehouseTypes.POSTGRES,
    organizationWarehouseCredentialsUuid: null,
    listAllDatabases: false,
    additionalDatabases: [],
    createdAt: new Date('2026-01-01'),
    updatedAt: new Date('2026-01-01'),
});

const credentials: CreatePostgresCredentials = {
    type: WarehouseTypes.POSTGRES,
    host: 'localhost',
    user: 'user',
    password: 'password',
    port: 5432,
    dbname: 'database',
    schema: 'public',
    requireUserCredentials: true,
};
const trinoCredentials: CreateTrinoCredentials = {
    ...credentials,
    type: WarehouseTypes.TRINO,
    port: 8080,
    http_scheme: 'http',
    requireUserCredentials: false,
};

const buildService = (mixedTypesEnabled = false) => {
    let primary = connection(primaryUuid, true);
    const extra = connection(extraUuid, false);
    const model = {
        getProject: vi.fn().mockResolvedValue(project),
        get: vi.fn().mockImplementation(async () => primary),
        list: vi.fn().mockImplementation(async () => [primary, extra]),
        lockProject: vi.fn().mockResolvedValue(undefined),
        updateListingSettings: vi
            .fn()
            .mockImplementation(async (_project, _uuid, settings) => {
                primary = { ...primary, ...settings };
            }),
        getBoundContent: vi.fn().mockResolvedValue({
            explores: ['private_explore'],
            dbtSources: [],
            sqlCharts: [],
            inFlightQueries: 0,
        }),
        clearOlderSqlChartVersionBindings: vi.fn(),
        deleteExtra: vi.fn(),
        insertEvent: vi.fn(),
        createExtra: vi.fn().mockResolvedValue({
            ...extra,
            warehouseType: WarehouseTypes.TRINO,
        }),
        updateExtraCredentials: vi.fn(),
        renameSingleConnection: vi.fn(),
        getCredentials: vi.fn().mockResolvedValue(credentials),
        getExtraCredentialSource: vi.fn().mockResolvedValue({
            credentials,
        }),
        transaction: vi.fn(),
    };
    model.transaction.mockImplementation(
        async (
            run: (
                transactionModel: WarehouseConnectionModel,
            ) => Promise<unknown>,
        ) => run(model as unknown as WarehouseConnectionModel),
    );
    const analytics = { track: vi.fn<LightdashAnalytics['track']>() };
    const featureFlagService = {
        get: vi
            .fn<FeatureFlagService['get']>()
            .mockImplementation(async ({ featureFlagId }) => ({
                id: featureFlagId,
                enabled:
                    featureFlagId === FeatureFlags.MixedWarehouseConnections
                        ? mixedTypesEnabled
                        : true,
            })),
    };
    const credentialPolicy = {
        assertCanWriteWarehouseConnection: vi.fn(),
        testWarehouseConnectionCredentialsForSave: vi
            .fn()
            .mockImplementation(
                async (_account, _organizationUuid, warehouseConnection) => ({
                    credentials: warehouseConnection,
                    result: { ok: true, hops: [] },
                }),
            ),
    };
    const projectModel = {
        getSummary: vi.fn().mockResolvedValue(summary),
        getWarehouseCredentialsForProject: vi
            .fn()
            .mockResolvedValue(credentials),
    };
    const service = new WarehouseConnectionService({
        warehouseConnectionModel: model as unknown as WarehouseConnectionModel,
        projectModel: projectModel as unknown as Pick<
            ProjectModel,
            'getSummary' | 'getWarehouseCredentialsForProject'
        >,
        userWarehouseCredentialsModel: {
            getByUuid: vi.fn(),
        } as unknown as Pick<UserWarehouseCredentialsModel, 'getByUuid'>,
        featureFlagService,
        licenseService: {
            canHoldMultipleConnections: vi.fn().mockReturnValue(true),
        } as unknown as Pick<LicenseService, 'canHoldMultipleConnections'>,
        credentialPolicy,
        analytics,
    });
    return {
        service,
        model,
        analytics,
        featureFlagService,
        credentialPolicy,
        projectModel,
    };
};

describe('WarehouseConnectionService lifecycle analytics', () => {
    it.each(
        (['create', 'update'] as const).flatMap((operation) =>
            [false, true].map((includeInlineCredentials) => ({
                operation,
                includeInlineCredentials,
            })),
        ),
    )(
        'rejects retired references on $operation with inline credentials $includeInlineCredentials',
        async ({ operation, includeInlineCredentials }) => {
            const { service, model, credentialPolicy } = buildService();
            const request = {
                name: 'Extra',
                warehouseType: WarehouseTypes.POSTGRES,
                organizationWarehouseCredentialsUuid: 'retired-credential',
                ...(includeInlineCredentials
                    ? { warehouseConnection: credentials }
                    : {}),
            };

            await expect(
                operation === 'create'
                    ? service.create(account, projectUuid, request)
                    : service.update(account, projectUuid, extraUuid, request),
            ).rejects.toThrow(
                'Organization warehouse credentials are no longer supported',
            );
            expect(model.createExtra).not.toHaveBeenCalled();
            expect(model.updateExtraCredentials).not.toHaveBeenCalled();
            expect(model.updateListingSettings).not.toHaveBeenCalled();
            expect(
                credentialPolicy.testWarehouseConnectionCredentialsForSave,
            ).not.toHaveBeenCalled();
        },
    );

    it('tracks the saved SQL runner listing settings for the primary connection', async () => {
        const { service, model, analytics } = buildService();

        await service.update(account, projectUuid, primaryUuid, {
            listAllDatabases: true,
            additionalDatabases: ['private_database'],
        });

        expect(vi.mocked(model.updateListingSettings)).toHaveBeenCalledWith(
            project,
            primaryUuid,
            {
                listAllDatabases: true,
                additionalDatabases: ['private_database'],
            },
        );
        expect(vi.mocked(analytics.track)).toHaveBeenCalledWith({
            event: 'warehouse_connection.updated',
            userId: account.user.userUuid,
            properties: {
                organizationId: organizationUuid,
                projectId: projectUuid,
                warehouseConnectionId: primaryUuid,
                warehouseType: WarehouseTypes.POSTGRES,
                connectionKind: 'primary',
                credentialSource: 'project',
                connectionCount: 2,
                listAllDatabases: true,
                additionalDatabaseCount: 1,
                changedCredentials: false,
                changedDatabaseSettings: true,
            },
        });
        expect(
            JSON.stringify(vi.mocked(analytics.track).mock.calls),
        ).not.toContain('private_database');
    });

    it('tracks a bound-content removal refusal without deleting the connection', async () => {
        const { service, model, analytics } = buildService();
        vi.mocked(model.get).mockResolvedValue(connection(extraUuid, false));
        vi.mocked(model.transaction).mockImplementation(async (run) => {
            try {
                return await run(model as unknown as WarehouseConnectionModel);
            } catch (error) {
                expect(vi.mocked(model.list)).not.toHaveBeenCalled();
                expect(vi.mocked(analytics.track)).not.toHaveBeenCalled();
                throw error;
            }
        });

        await expect(
            service.delete(account, projectUuid, extraUuid),
        ).rejects.toBeInstanceOf(ConflictError);

        expect(vi.mocked(model.deleteExtra)).not.toHaveBeenCalled();
        expect(vi.mocked(analytics.track)).toHaveBeenCalledWith({
            event: 'warehouse_connection.action_refused',
            userId: account.user.userUuid,
            properties: {
                organizationId: organizationUuid,
                projectId: projectUuid,
                warehouseConnectionId: extraUuid,
                warehouseType: WarehouseTypes.POSTGRES,
                connectionKind: 'extra',
                credentialSource: null,
                connectionCount: 2,
                operation: 'remove',
                reason: 'bound_content',
            },
        });
        expect(
            JSON.stringify(vi.mocked(analytics.track).mock.calls),
        ).not.toContain('private_explore');
    });

    it('classifies a refused original-connection removal as primary', async () => {
        const { service, model, analytics } = buildService();
        vi.mocked(model.transaction).mockImplementation(async (run) => {
            try {
                return await run(model as unknown as WarehouseConnectionModel);
            } catch (error) {
                expect(vi.mocked(model.list)).not.toHaveBeenCalled();
                expect(vi.mocked(analytics.track)).not.toHaveBeenCalled();
                throw error;
            }
        });

        await expect(
            service.delete(account, projectUuid, primaryUuid),
        ).rejects.toBeInstanceOf(ConflictError);

        expect(vi.mocked(model.deleteExtra)).not.toHaveBeenCalled();
        expect(vi.mocked(analytics.track)).toHaveBeenCalledWith(
            expect.objectContaining({
                event: 'warehouse_connection.action_refused',
                properties: expect.objectContaining({
                    warehouseConnectionId: primaryUuid,
                    connectionKind: 'primary',
                    operation: 'remove',
                    reason: 'original_connection',
                }),
            }),
        );
    });
});

describe('WarehouseConnectionService mixed warehouse types', () => {
    it.each(['create', 'update'] as const)(
        'refuses a Trino extra with the flag off on %s',
        async (operation) => {
            const { service, model, analytics, credentialPolicy } =
                buildService();
            model.get.mockResolvedValue({
                ...connection(extraUuid, false),
                warehouseType: WarehouseTypes.TRINO,
            });
            model.getCredentials.mockResolvedValue(trinoCredentials);
            const request = {
                name: 'Trino',
                warehouseConnection: trinoCredentials,
            };
            await expect(
                operation === 'create'
                    ? service.create(account, projectUuid, request)
                    : service.update(account, projectUuid, extraUuid, request),
            ).rejects.toThrow(
                'An extra connection must use the same warehouse type as the original connection.',
            );
            expect(
                credentialPolicy.testWarehouseConnectionCredentialsForSave,
            ).not.toHaveBeenCalled();
            expect(analytics.track).toHaveBeenCalledWith(
                expect.objectContaining({
                    event: 'warehouse_connection.action_refused',
                    properties: expect.objectContaining({
                        reason: 'warehouse_type_mismatch',
                    }),
                }),
            );
        },
    );

    it.each(['create', 'update'] as const)(
        'allows a Trino extra with its own credential requirement on %s',
        async (operation) => {
            const {
                service,
                model,
                analytics,
                featureFlagService,
                credentialPolicy,
            } = buildService(true);
            model.get.mockResolvedValue({
                ...connection(extraUuid, false),
                warehouseType: WarehouseTypes.TRINO,
            });
            model.getCredentials.mockResolvedValue(trinoCredentials);
            const request = {
                name: 'Trino',
                warehouseConnection: trinoCredentials,
            };
            await (operation === 'create'
                ? service.create(account, projectUuid, request)
                : service.update(account, projectUuid, extraUuid, request));
            expect(
                credentialPolicy.testWarehouseConnectionCredentialsForSave,
            ).toHaveBeenCalledWith(
                account,
                organizationUuid,
                expect.objectContaining({
                    type: WarehouseTypes.TRINO,
                    requireUserCredentials: false,
                }),
            );
            const savedSource =
                operation === 'create'
                    ? model.createExtra.mock.calls[0][1].source
                    : model.updateExtraCredentials.mock.calls[0][2];
            expect(savedSource).toEqual({
                kind: 'project',
                credentials: trinoCredentials,
            });
            expect(
                featureFlagService.get.mock.calls.filter(
                    ([args]) =>
                        args.featureFlagId ===
                        FeatureFlags.MixedWarehouseConnections,
                ),
            ).toContainEqual([
                {
                    user: {
                        userUuid: account.user.userUuid,
                        organizationUuid,
                    },
                    featureFlagId: FeatureFlags.MixedWarehouseConnections,
                },
            ]);
            expect(analytics.track).not.toHaveBeenCalledWith(
                expect.objectContaining({
                    event: 'warehouse_connection.action_refused',
                }),
            );
        },
    );

    it.each(['create', 'update'] as const)(
        'rechecks the warehouse type inside the %s transaction with the same flag value',
        async (operation) => {
            const { service, model, featureFlagService } = buildService();
            model.get.mockResolvedValue(connection(extraUuid, false));
            model.getProject.mockResolvedValueOnce(project).mockResolvedValue({
                ...project,
                originalWarehouseType: WarehouseTypes.SNOWFLAKE,
            });
            const request = { name: 'Extra', warehouseConnection: credentials };
            await expect(
                operation === 'create'
                    ? service.create(account, projectUuid, request)
                    : service.update(account, projectUuid, extraUuid, request),
            ).rejects.toThrow(
                'An extra connection must use the same warehouse type as the original connection.',
            );
            expect(model.createExtra).not.toHaveBeenCalled();
            expect(model.updateExtraCredentials).not.toHaveBeenCalled();
            expect(
                featureFlagService.get.mock.calls.filter(
                    ([args]) =>
                        args.featureFlagId ===
                        FeatureFlags.MixedWarehouseConnections,
                ),
            ).toHaveLength(operation === 'create' ? 2 : 1);
        },
    );

    it.each(['create', 'update'] as const)(
        'refuses optional personal credentials without shared Snowflake credentials on %s',
        async (operation) => {
            const { service, model, projectModel, credentialPolicy } =
                buildService();
            const snowflake = warehouseConnectionCredentials[
                WarehouseTypes.SNOWFLAKE
            ] as CreateSnowflakeCredentials;
            model.getProject.mockResolvedValue({
                ...project,
                originalWarehouseType: WarehouseTypes.SNOWFLAKE,
            });
            model.get.mockResolvedValue({
                ...connection(extraUuid, false),
                warehouseType: WarehouseTypes.SNOWFLAKE,
            });
            projectModel.getWarehouseCredentialsForProject.mockResolvedValue({
                ...snowflake,
                requireUserCredentials: false,
            });
            const request = {
                name: 'Extra',
                warehouseConnection: {
                    ...snowflake,
                    authenticationType: SnowflakeAuthenticationType.NONE,
                    allowUserCredentials: true,
                },
            };
            const save =
                operation === 'create'
                    ? service.create(account, projectUuid, request)
                    : service.update(account, projectUuid, extraUuid, request);
            await expect(save).rejects.toThrow(ParameterError);
            await expect(save).rejects.toThrow(
                'Personal credentials can only be optional when the connection stores shared credentials.',
            );
            expect(model.createExtra).not.toHaveBeenCalled();
            expect(model.updateExtraCredentials).not.toHaveBeenCalled();
            expect(
                credentialPolicy.testWarehouseConnectionCredentialsForSave,
            ).not.toHaveBeenCalled();
        },
    );

    it('keeps primary credential inheritance for the same warehouse type with the flag off', async () => {
        const { service, model, credentialPolicy } = buildService();
        await service.create(account, projectUuid, {
            name: 'Extra',
            warehouseConnection: {
                ...credentials,
                requireUserCredentials: false,
            },
        });
        expect(
            credentialPolicy.testWarehouseConnectionCredentialsForSave,
        ).toHaveBeenCalledWith(
            account,
            organizationUuid,
            expect.objectContaining({ requireUserCredentials: true }),
        );
        expect(
            model.createExtra.mock.calls[0][1].source.credentials
                .requireUserCredentials,
        ).toBe(true);
    });
});

describe('WarehouseConnectionService warehouse matrix', () => {
    it.each([
        {
            ...(warehouseConnectionCredentials[
                WarehouseTypes.BIGQUERY
            ] as CreateBigqueryCredentials),
            type: WarehouseTypes.BIGQUERY as const,
            authenticationType: BigqueryAuthenticationType.SSO,
            requireUserCredentials: true,
        },
        {
            ...(warehouseConnectionCredentials[
                WarehouseTypes.REDSHIFT
            ] as CreateRedshiftCredentials),
            type: WarehouseTypes.REDSHIFT as const,
            authenticationType: RedshiftAuthenticationType.IAM_BROWSER,
            requireUserCredentials: true,
        },
    ])(
        'refuses personal-only $type credentials before saving',
        async (warehouseConnection) => {
            const { service, model, credentialPolicy } = buildService(true);
            await expect(
                service.create(account, projectUuid, {
                    name: 'Extra',
                    warehouseConnection,
                }),
            ).rejects.toThrow(ParameterError);
            model.get.mockResolvedValue({
                ...connection(extraUuid, false),
                warehouseType: warehouseConnection.type,
            });
            await expect(
                service.update(account, projectUuid, extraUuid, {
                    warehouseConnection,
                }),
            ).rejects.toThrow('compilation requires shared credentials');
            expect(model.createExtra).not.toHaveBeenCalled();
            expect(model.updateExtraCredentials).not.toHaveBeenCalled();
            expect(
                credentialPolicy.testWarehouseConnectionCredentialsForSave,
            ).not.toHaveBeenCalled();
        },
    );
    it.each(Object.values(warehouseConnectionCredentials))(
        'allows $type on a Postgres primary with mixed types enabled',
        async (warehouseConnection) => {
            const { service, model } = buildService(true);
            await service.create(account, projectUuid, {
                name: warehouseConnection.type,
                warehouseConnection,
            });
            expect(model.createExtra).toHaveBeenCalledWith(
                project,
                expect.objectContaining({
                    warehouseType: warehouseConnection.type,
                }),
            );
        },
    );
    it.each(
        Object.values(warehouseConnectionCredentials).filter(
            (value) => value.type !== WarehouseTypes.POSTGRES,
        ),
    )(
        'refuses $type on a Postgres primary with mixed types disabled',
        async (warehouseConnection) => {
            const { service, model, credentialPolicy } = buildService(false);
            await expect(
                service.create(account, projectUuid, {
                    name: warehouseConnection.type,
                    warehouseConnection,
                }),
            ).rejects.toThrow('same warehouse type');
            expect(model.createExtra).not.toHaveBeenCalled();
            expect(
                credentialPolicy.testWarehouseConnectionCredentialsForSave,
            ).not.toHaveBeenCalled();
        },
    );
    it('refuses internal analytics from project credentials', async () => {
        const { service, model } = buildService(true);
        const warehouseConnection = {
            type: WarehouseTypes.DUCKDB,
            connectionType: DuckdbConnectionType.ANALYTICS,
            database: 'memory',
            schema: 'main',
        } as const;
        await expect(
            service.create(account, projectUuid, {
                name: 'Analytics',
                warehouseConnection,
            }),
        ).rejects.toThrow('Internal analytics');
        expect(model.createExtra).not.toHaveBeenCalled();
    });
});

describe('WarehouseConnectionService database listing validation', () => {
    it.each(
        Object.values(warehouseConnectionCredentials).filter(
            (candidate) =>
                candidate.type !== WarehouseTypes.POSTGRES &&
                candidate.type !== WarehouseTypes.ATHENA,
        ),
    )(
        'refuses database listing on $type at create and update',
        async (warehouseConnection) => {
            const { service, model, credentialPolicy } = buildService(true);
            await expect(
                service.create(account, projectUuid, {
                    name: 'Extra',
                    warehouseConnection,
                    additionalDatabases: ['ignored'],
                }),
            ).rejects.toThrow('Database listing settings are not supported');
            model.get.mockResolvedValue({
                ...connection(extraUuid, false),
                warehouseType: warehouseConnection.type,
            });
            await expect(
                service.update(account, projectUuid, extraUuid, {
                    listAllDatabases: true,
                }),
            ).rejects.toThrow('Database listing settings are not supported');
            expect(model.createExtra).not.toHaveBeenCalled();
            expect(model.updateListingSettings).not.toHaveBeenCalled();
            expect(
                credentialPolicy.testWarehouseConnectionCredentialsForSave,
            ).not.toHaveBeenCalled();
        },
    );
    it('keeps listing settings on a Snowflake extra with the flag off', async () => {
        const { service, model } = buildService(false);
        model.getProject.mockResolvedValue({
            ...project,
            originalWarehouseType: WarehouseTypes.SNOWFLAKE,
        });
        model.get.mockResolvedValue({
            ...connection(extraUuid, false),
            warehouseType: WarehouseTypes.SNOWFLAKE,
        });
        await service.update(account, projectUuid, extraUuid, {
            listAllDatabases: true,
        });
        expect(model.updateListingSettings).toHaveBeenCalledWith(
            expect.anything(),
            extraUuid,
            expect.objectContaining({ listAllDatabases: true }),
        );
    });
});

describe('WarehouseConnectionService primary DuckDB variants', () => {
    it('refuses an analytics primary before testing the extra', async () => {
        const { service, model, projectModel, credentialPolicy } =
            buildService(true);
        model.getProject.mockResolvedValue({
            ...project,
            originalWarehouseType: WarehouseTypes.DUCKDB,
        });
        projectModel.getWarehouseCredentialsForProject.mockResolvedValue({
            type: WarehouseTypes.DUCKDB,
            connectionType: DuckdbConnectionType.ANALYTICS,
            database: 'memory',
            schema: 'main',
        });
        await expect(
            service.create(account, projectUuid, {
                name: 'Extra',
                warehouseConnection: trinoCredentials,
            }),
        ).rejects.toThrow('user-connectable warehouse connection');
        expect(
            credentialPolicy.testWarehouseConnectionCredentialsForSave,
        ).not.toHaveBeenCalled();
        expect(model.createExtra).not.toHaveBeenCalled();
    });
});

describe('connection details credential redaction', () => {
    it.each(credentialRedactionCases)(
        'removes every secret value from $name',
        async ({ credentials: savedCredentials }) => {
            const { service, model } = buildService(true);
            model.get.mockResolvedValue({
                ...connection(extraUuid, false),
                warehouseType: savedCredentials.type,
            });
            model.getExtraCredentialSource.mockResolvedValue({
                credentials: savedCredentials,
            });
            const response = await service.get(account, projectUuid, extraUuid);
            expect(response.warehouseConnection?.type).toBe(
                savedCredentials.type,
            );
            expect(JSON.stringify(response)).not.toContain('__SECRET_');
            expect(
                JSON.stringify(await service.list(account, projectUuid)),
            ).not.toContain('__SECRET_');
        },
    );
});

describe('connection type immutability', () => {
    it.each(
        [false, true].flatMap((enabled) =>
            ['project'].map((source) => ({ enabled, source })),
        ),
    )(
        "refuses a type change with flag $enabled and $source credentials, with main's message when off",
        async ({ enabled }) => {
            const { service, model, credentialPolicy } = buildService(enabled);
            model.get.mockResolvedValue(connection(extraUuid, false));
            await expect(
                service.update(account, projectUuid, extraUuid, {
                    warehouseConnection: trinoCredentials,
                }),
            ).rejects.toThrow(
                enabled
                    ? "A connection's warehouse type cannot be changed. Add a new connection instead."
                    : 'An extra connection must use the same warehouse type as the original connection.',
            );
            expect(model.transaction).not.toHaveBeenCalled();
            expect(
                credentialPolicy.testWarehouseConnectionCredentialsForSave,
            ).not.toHaveBeenCalled();
        },
    );
    it('rechecks the existing type after the project lock', async () => {
        const { service, model } = buildService(true);
        model.get
            .mockResolvedValueOnce(connection(extraUuid, false))
            .mockResolvedValue({
                ...connection(extraUuid, false),
                warehouseType: WarehouseTypes.TRINO,
            });
        await expect(
            service.update(account, projectUuid, extraUuid, {
                warehouseConnection: credentials,
            }),
        ).rejects.toThrow(
            "A connection's warehouse type cannot be changed. Add a new connection instead.",
        );
        expect(model.updateExtraCredentials).not.toHaveBeenCalled();
    });
});

describe('preview extra connection CLI refresh', () => {
    const tunnel = {
        useSshTunnel: true,
        sshTunnelHost: 'extra-bastion',
        sshTunnelPort: 22,
        sshTunnelUser: 'extra-user',
        sshTunnelPublicKey: 'extra-public-key',
    };
    const upstream = { ...project, projectUuid: 'upstream' };
    const parentCredentials = {
        ...credentials,
        ...tunnel,
        password: 'parent-password',
        sshTunnelPrivateKey: 'parent-private-key',
    };
    const setupRefresh = (
        saved: CreatePostgresCredentials = { ...credentials, ...tunnel },
        method = RequestMethod.CLI,
    ) => {
        const h = buildService(true);
        h.projectModel.getSummary.mockResolvedValue({
            ...summary,
            type: ProjectType.PREVIEW,
            upstreamProjectUuid: upstream.projectUuid,
        });
        h.model.get.mockResolvedValue(connection(extraUuid, false));
        h.model.getProject.mockImplementation(async (uuid: string) =>
            uuid === upstream.projectUuid ? upstream : project,
        );
        h.model.list.mockImplementation(async (p: typeof project) =>
            p.projectUuid === upstream.projectUuid
                ? [connection('upstream-extra', false)]
                : [connection(primaryUuid, true), connection(extraUuid, false)],
        );
        h.model.getCredentials.mockImplementation(async (p: typeof project) =>
            p.projectUuid === upstream.projectUuid ? parentCredentials : saved,
        );
        return {
            ...h,
            refresh: (
                connectionCredentials = {
                    ...credentials,
                    password: 'fresh-password',
                },
            ) =>
                h.service.update(
                    account,
                    projectUuid,
                    extraUuid,
                    { warehouseConnection: connectionCredentials },
                    method,
                ),
        };
    };
    it.each([RequestMethod.CLI, RequestMethod.CLI_CI])(
        '%s preserves the extra connection tunnel',
        async (method) => {
            const h = setupRefresh(undefined, method);
            await h.refresh();
            expect(h.model.updateExtraCredentials).toHaveBeenCalledWith(
                project,
                extraUuid,
                {
                    kind: 'project',
                    credentials: expect.objectContaining({
                        ...tunnel,
                        password: 'fresh-password',
                    }),
                },
            );
        },
    );
    it.each([RequestMethod.CLI, RequestMethod.CLI_CI])(
        '%s heals from the matching upstream extra connection',
        async (method) => {
            const h = setupRefresh(credentials, method);
            await h.refresh();
            expect(h.model.getCredentials).toHaveBeenCalledWith(
                upstream,
                'upstream-extra',
            );
            expect(
                h.credentialPolicy.testWarehouseConnectionCredentialsForSave,
            ).toHaveBeenCalledWith(
                account,
                organizationUuid,
                expect.objectContaining({
                    ...tunnel,
                    password: 'fresh-password',
                }),
            );
            const stored =
                h.model.updateExtraCredentials.mock.calls[0][2].credentials;
            // Same parent destination and public key: destination-bound inheritance carries the parent key.
            expect(stored).toMatchObject({
                sshTunnelPrivateKey: 'parent-private-key',
            });
            expect(stored).not.toMatchObject({ password: 'parent-password' });
        },
    );
    it.each([false, true])(
        'a Snowflake extra on a different warehouse requires user credentials only when inheriting across warehouses (%s)',
        async (flagEnabled) => {
            const developer: CreateSnowflakeCredentials = {
                type: WarehouseTypes.SNOWFLAKE,
                account: 'account',
                user: 'developer',
                password: 'fresh-password',
                database: 'DEV',
                warehouse: 'DEV_WH',
                schema: 'dbt_developer',
            };
            const snowflakeExtra = (uuid: string) => ({
                ...connection(uuid, false),
                warehouseType: WarehouseTypes.SNOWFLAKE,
            });
            const h = setupRefresh();
            h.model.get.mockResolvedValue(snowflakeExtra(extraUuid));
            h.model.list.mockImplementation(async (p: typeof project) =>
                p.projectUuid === upstream.projectUuid
                    ? [snowflakeExtra('upstream-extra')]
                    : [
                          connection(primaryUuid, true),
                          snowflakeExtra(extraUuid),
                      ],
            );
            h.model.getCredentials.mockImplementation(
                async (p: typeof project) =>
                    p.projectUuid === upstream.projectUuid
                        ? {
                              ...developer,
                              user: 'service_user',
                              password: 'parent-password',
                              warehouse: 'PROD_WH',
                              requireUserCredentials: true,
                          }
                        : developer,
            );
            h.featureFlagService.get.mockImplementation(
                async ({ featureFlagId }) => ({
                    id: featureFlagId,
                    enabled:
                        featureFlagId ===
                        FeatureFlags.PreviewInheritsAcrossWarehouses
                            ? flagEnabled
                            : true,
                }),
            );

            await h.service.update(
                account,
                projectUuid,
                extraUuid,
                { warehouseConnection: developer },
                RequestMethod.CLI,
            );

            const stored =
                h.model.updateExtraCredentials.mock.calls[0][2].credentials;
            expect(stored).toMatchObject(developer);
            expect(stored.requireUserCredentials).toBe(flagEnabled);
            expect(h.featureFlagService.get).toHaveBeenCalledWith({
                user: { organizationUuid },
                featureFlagId: FeatureFlags.PreviewInheritsAcrossWarehouses,
            });
        },
    );
    it('preserves the preview own tunnel and explicit opt-out', async () => {
        const custom = {
            ...tunnel,
            sshTunnelHost: 'preview-bastion',
            sshTunnelUser: 'preview-user',
            sshTunnelPublicKey: 'preview-public-key',
            useSshTunnel: false,
        };
        const h = setupRefresh({ ...credentials, ...custom });
        await h.refresh();
        expect(h.model.updateExtraCredentials).toHaveBeenCalledWith(
            project,
            extraUuid,
            { kind: 'project', credentials: expect.objectContaining(custom) },
        );
    });
    it.each([RequestMethod.WEB_APP, RequestMethod.BACKEND])(
        '%s keeps replacement behaviour',
        async (method) => {
            const h = setupRefresh(undefined, method);
            await h.refresh();
            expect(h.model.getProject).not.toHaveBeenCalledWith(
                upstream.projectUuid,
            );
            expect(
                h.model.updateExtraCredentials.mock.calls[0][2].credentials,
            ).not.toHaveProperty('sshTunnelHost');
        },
    );
    it('does not inherit on a non-preview', async () => {
        const h = setupRefresh();
        h.projectModel.getSummary.mockResolvedValue(summary);
        await h.refresh();
        expect(
            h.model.updateExtraCredentials.mock.calls[0][2].credentials,
        ).not.toHaveProperty('sshTunnelHost');
    });
    it('does not fall back to an unrelated upstream connection', async () => {
        const h = setupRefresh(credentials);
        h.model.list.mockResolvedValue([
            { ...connection('other', false), name: 'Other' },
        ]);
        await h.refresh();
        expect(
            h.model.updateExtraCredentials.mock.calls[0][2].credentials,
        ).not.toHaveProperty('sshTunnelHost');
    });
    it('rejects an upstream from a different organization before reading credentials', async () => {
        const h = setupRefresh();
        h.model.getProject.mockImplementation(async (uuid: string) =>
            uuid === upstream.projectUuid
                ? { ...upstream, organizationUuid: 'different-org' }
                : project,
        );
        await expect(h.refresh()).rejects.toThrow();
        expect(h.model.getCredentials).not.toHaveBeenCalledWith(
            expect.objectContaining({ projectUuid: upstream.projectUuid }),
            expect.anything(),
        );
        expect(h.model.updateExtraCredentials).not.toHaveBeenCalled();
    });
    it('does not persist if the merged connection fails its test', async () => {
        const h = setupRefresh(credentials);
        h.credentialPolicy.testWarehouseConnectionCredentialsForSave.mockRejectedValue(
            new Error('tunnel unavailable'),
        );
        await expect(h.refresh()).rejects.toThrow('tunnel unavailable');
        expect(h.model.updateExtraCredentials).not.toHaveBeenCalled();
    });
});

describe.each([
    {
        name: 'Postgres',
        warehouseType: WarehouseTypes.POSTGRES,
        incoming: {
            ...credentials,
            password: 'fresh-password',
        } as CreatePostgresCredentials | CreateRedshiftCredentials,
    },
    {
        name: 'Redshift IAM',
        warehouseType: WarehouseTypes.REDSHIFT,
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
        } as CreatePostgresCredentials | CreateRedshiftCredentials,
    },
])(
    'preview extra $name connection SSH key inheritance',
    ({ warehouseType, incoming }) => {
        const tunnel = {
            useSshTunnel: true,
            sshTunnelHost: 'extra-bastion',
            sshTunnelPort: 22,
            sshTunnelUser: 'extra-user',
            sshTunnelPublicKey: 'extra-public-key',
        };
        const upstream = { ...project, projectUuid: 'upstream' };
        const parent = {
            ...incoming,
            ...tunnel,
            password: 'parent-password',
            accessKeyId: 'parent-key',
            secretAccessKey: 'parent-secret',
            sessionToken: 'parent-session',
            sshTunnelPrivateKey: 'parent-private-key',
        };
        const extra = { ...connection(extraUuid, false), warehouseType };
        const setupRefresh = (
            saved: Record<string, unknown>,
            parentPatch: Record<string, unknown> = {},
        ) => {
            const h = buildService(true);
            let stored = saved;
            h.projectModel.getSummary.mockResolvedValue({
                ...summary,
                type: ProjectType.PREVIEW,
                upstreamProjectUuid: upstream.projectUuid,
            });
            h.model.get.mockResolvedValue(extra);
            h.model.getProject.mockImplementation(async (uuid: string) =>
                uuid === upstream.projectUuid ? upstream : project,
            );
            h.model.list.mockImplementation(async (p: typeof project) =>
                p.projectUuid === upstream.projectUuid
                    ? [
                          {
                              ...connection('upstream-extra', false),
                              warehouseType,
                          },
                      ]
                    : [connection(primaryUuid, true), extra],
            );
            h.model.getCredentials.mockImplementation(
                async (p: typeof project) =>
                    p.projectUuid === upstream.projectUuid
                        ? { ...parent, ...parentPatch }
                        : stored,
            );
            h.model.updateExtraCredentials.mockImplementation(
                async (_p, _uuid, source: { credentials: typeof stored }) => {
                    stored = source.credentials;
                },
            );
            h.credentialPolicy.testWarehouseConnectionCredentialsForSave.mockImplementation(
                async (_account, _organizationUuid, warehouseConnection) => {
                    if (
                        warehouseConnection.useSshTunnel === true &&
                        !warehouseConnection.sshTunnelPrivateKey
                    ) {
                        throw new ParameterError(
                            SSH_TUNNEL_KEY_UNKNOWN_MESSAGE,
                        );
                    }
                    return {
                        credentials: warehouseConnection,
                        result: { ok: true, hops: [] },
                    };
                },
            );
            return {
                ...h,
                stored: () => stored,
                refresh: (payload: Record<string, unknown> = {}) =>
                    h.service.update(
                        account,
                        projectUuid,
                        extraUuid,
                        {
                            warehouseConnection: {
                                ...incoming,
                                ...payload,
                            } as CreatePostgresCredentials,
                        },
                        RequestMethod.CLI,
                    ),
            };
        };
        const expectNoParentSecrets = (value: unknown) =>
            expect(JSON.stringify(value ?? null)).not.toMatch(
                /parent-(password|key|secret|session)"/,
            );

        it('carries the parent key for the same destination', async () => {
            const h = setupRefresh({ ...incoming, ...tunnel });
            await h.refresh();
            expect(h.stored()).toMatchObject({
                ...tunnel,
                sshTunnelPrivateKey: 'parent-private-key',
            });
            expectNoParentSecrets(h.stored());
        });
        it('keeps working across consecutive refreshes', async () => {
            const h = setupRefresh({ ...incoming, ...tunnel });
            await h.refresh();
            await h.refresh();
            expect(h.model.updateExtraCredentials).toHaveBeenCalledTimes(2);
            expect(h.stored()).toMatchObject({
                sshTunnelPrivateKey: 'parent-private-key',
            });
            expectNoParentSecrets(h.stored());
        });
        it('keeps the preview own saved private key', async () => {
            const h = setupRefresh({
                ...incoming,
                ...tunnel,
                sshTunnelPrivateKey: 'preview-private-key',
            });
            await h.refresh();
            expect(h.stored()).toMatchObject({
                sshTunnelPrivateKey: 'preview-private-key',
            });
        });
        it.each([
            ['a changed tunnel host', { sshTunnelHost: 'other-bastion' }, {}],
            ['a changed tunnel port', { sshTunnelPort: 2222 }, {}],
            ['a changed tunnel user', { sshTunnelUser: 'other-user' }, {}],
            ['a changed warehouse host', {}, { host: 'moved-warehouse' }],
            ['a changed warehouse port', {}, { port: 6543 }],
            [
                'a different public key',
                { sshTunnelPublicKey: 'previous-public-key' },
                {},
            ],
        ])(
            'does not carry the parent key to %s',
            async (_case, savedPatch, payload) => {
                const h = setupRefresh({
                    ...incoming,
                    ...tunnel,
                    ...savedPatch,
                });
                await expect(h.refresh(payload)).rejects.toMatchObject({
                    statusCode: 400,
                    message: SSH_TUNNEL_KEY_UNKNOWN_MESSAGE,
                });
                expect(h.model.updateExtraCredentials).not.toHaveBeenCalled();
            },
        );
        it('does not carry the parent key to a preview tunnel opt-out', async () => {
            const h = setupRefresh({
                ...incoming,
                ...tunnel,
                useSshTunnel: false,
            });
            await h.refresh();
            expect(h.stored()).not.toHaveProperty('sshTunnelPrivateKey');
            expectNoParentSecrets(h.stored());
        });
        it('does not carry the parent key when the parent has no tunnel', async () => {
            const h = setupRefresh(
                { ...incoming, ...tunnel },
                { useSshTunnel: false },
            );
            await expect(h.refresh()).rejects.toMatchObject({
                statusCode: 400,
                message: SSH_TUNNEL_KEY_UNKNOWN_MESSAGE,
            });
        });
        it('does not read or carry the key of an upstream in another organisation', async () => {
            const h = setupRefresh({ ...incoming, ...tunnel });
            h.model.getProject.mockImplementation(async (uuid: string) =>
                uuid === upstream.projectUuid
                    ? { ...upstream, organizationUuid: 'other-organisation' }
                    : project,
            );
            await expect(h.refresh()).rejects.toThrow();
            expect(
                h.credentialPolicy.testWarehouseConnectionCredentialsForSave,
            ).not.toHaveBeenCalled();
            expect(h.model.updateExtraCredentials).not.toHaveBeenCalled();
        });
    },
);

describe('WarehouseConnectionService single connection rename', () => {
    const singleProject = { ...project, connectionMode: 'single' as const };

    it('saves the trimmed name on a single connection project', async () => {
        const { service, model, credentialPolicy } = buildService();
        model.getProject.mockResolvedValue(singleProject);

        await expect(
            service.renameSingleConnection(
                account,
                projectUuid,
                '  Analytics warehouse  ',
            ),
        ).resolves.toEqual({ name: 'Analytics warehouse' });

        expect(model.lockProject).toHaveBeenCalledWith(projectUuid);
        expect(model.renameSingleConnection).toHaveBeenCalledWith(
            projectUuid,
            'Analytics warehouse',
        );
        expect(
            credentialPolicy.assertCanWriteWarehouseConnection,
        ).toHaveBeenCalledWith(account, summary, {
            warehouseConnection: undefined,
        });
    });

    it('refuses an account that cannot manage the project', async () => {
        const { service, model } = buildService();
        model.getProject.mockResolvedValue(singleProject);
        const viewer = fromSession(
            {
                ...defaultSessionUser,
                organizationUuid,
                ability: new Ability<PossibleAbilities>([
                    { subject: 'Project', action: 'view' },
                ]),
            },
            'session-cookie',
        );

        await expect(
            service.renameSingleConnection(viewer, projectUuid, 'Analytics'),
        ).rejects.toThrow(ForbiddenError);
        expect(model.renameSingleConnection).not.toHaveBeenCalled();
    });

    it('refuses when the warehouse credential policy refuses the write', async () => {
        const { service, model, credentialPolicy } = buildService();
        model.getProject.mockResolvedValue(singleProject);
        credentialPolicy.assertCanWriteWarehouseConnection.mockImplementation(
            () => {
                throw new ForbiddenError('Provisioned connection');
            },
        );

        await expect(
            service.renameSingleConnection(account, projectUuid, 'Analytics'),
        ).rejects.toThrow('Provisioned connection');
        expect(model.renameSingleConnection).not.toHaveBeenCalled();
    });

    it.each([
        ['blank', '   ', 'Enter a name'],
        ['too long', 'a'.repeat(101), 'Name must be 100 characters or fewer'],
    ])('refuses a %s name', async (_case, name, message) => {
        const { service, model } = buildService();
        model.getProject.mockResolvedValue(singleProject);

        const rename = service.renameSingleConnection(
            account,
            projectUuid,
            name,
        );
        await expect(rename).rejects.toThrow(ParameterError);
        await expect(rename).rejects.toThrow(message);
        expect(model.renameSingleConnection).not.toHaveBeenCalled();
    });

    it('refuses a project with multiple connections', async () => {
        const { service, model } = buildService();

        const rename = service.renameSingleConnection(
            account,
            projectUuid,
            'Analytics',
        );
        await expect(rename).rejects.toThrow(ConflictError);
        await expect(rename).rejects.toThrow(
            SINGLE_CONNECTION_RENAME_IN_MULTI_MODE_MESSAGE,
        );
        expect(model.lockProject).not.toHaveBeenCalled();
        expect(model.renameSingleConnection).not.toHaveBeenCalled();
    });

    it('refuses when the project switched to multiple connections before the lock', async () => {
        const { service, model } = buildService();
        model.getProject
            .mockResolvedValueOnce(singleProject)
            .mockResolvedValueOnce(project);

        await expect(
            service.renameSingleConnection(account, projectUuid, 'Analytics'),
        ).rejects.toThrow(SINGLE_CONNECTION_RENAME_IN_MULTI_MODE_MESSAGE);
        expect(model.lockProject).toHaveBeenCalledWith(projectUuid);
        expect(model.renameSingleConnection).not.toHaveBeenCalled();
    });
});
