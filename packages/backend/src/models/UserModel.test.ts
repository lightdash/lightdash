import {
    Ability,
    AbilityBuilder,
    subject,
    type RawRuleOf,
} from '@casl/ability';
import {
    CommercialFeatureFlags,
    LightdashMode,
    LightdashUser,
    MemberAbility,
    NotFoundError,
    OpenIdIdentityIssuerType,
    OrganizationMemberRole,
    projectMemberAbilities,
    ProjectMemberRole,
    ProjectType,
    ServiceAccountScope,
    UserWarehouseCredentialPurpose,
    type SessionUser,
} from '@lightdash/common';
import bcrypt from 'bcrypt';
import knex, { type Knex } from 'knex';
import { getTracker, MockClient, type Tracker } from 'knex-mock-client';
import { type LightdashConfig } from '../config/parseConfig';
import { EmailTableName } from '../database/entities/emails';
import { OpenIdIdentitiesTableName } from '../database/entities/openIdIdentities';
import { PasswordLoginTableName } from '../database/entities/passwordLogins';
import { ProjectMembershipCustomRolesTableName } from '../database/entities/projectMembershipCustomRoles';
import { ProjectMembershipsTableName } from '../database/entities/projectMemberships';
import { ProjectTableName } from '../database/entities/projects';
import {
    RolesTableName,
    ScopedRolesTableName,
} from '../database/entities/roles';
import { UserTableName } from '../database/entities/users';
import { UserWarehouseCredentialsTableName } from '../database/entities/userWarehouseCredentials';
import { hashWithSecret } from '../utils/hash';
import { type FeatureFlagModel } from './FeatureFlagModel/FeatureFlagModel';
import {
    mapDbUserDetailsToLightdashUser,
    PasswordLoginLockStartedError,
    UserModel,
    type DbUserDetails,
} from './UserModel';

vi.mock('../utils/hash', () => ({
    hash: vi.fn(async (s: string) => `bcrypt:env:${s}`),
    hashWithSecret: vi.fn(
        async (s: string, secret: string) => `bcrypt:${secret}:${s}`,
    ),
    deprecatedHash: vi.fn((s: string) => `sha256:${s}`),
}));

type TestableUserModel = {
    hasAuthentication: (userUuid: string, trx?: Knex) => Promise<boolean>;
    getTrainingProjects: (
        organizationId: number,
        userUuid: string,
        training?: {
            project_uuid: string;
            created_by_user_uuid: string | null;
        },
        trx?: Knex,
    ) => Promise<
        {
            projectUuid: string;
            projectType: ProjectType;
            createdByUserUuid: string | null;
        }[]
    >;
    getOrganizationTrainingProject: (
        organizationId: number,
        trx?: Knex,
    ) => Promise<
        | { project_uuid: string; created_by_user_uuid: string | null }
        | undefined
    >;
    getUserProjectRoles: (
        userUuid: string,
        options?: { trx?: Knex },
    ) => Promise<never[]>;
    getUserGroupProjectRoles: (
        userId: number,
        organizationId: number,
        userUuid: string,
        trx?: Knex,
    ) => Promise<never[]>;
    getOrganizationExtraRoleUuids: (
        userId: number,
        organizationId: number,
        trx?: Knex,
    ) => Promise<string[]>;
    findServiceAccountByUserUuid: UserModel['findServiceAccountByUserUuid'];
    customRoleScopes: (
        roleUuids: string[],
        trx?: Knex,
    ) => Promise<Record<string, string[]>>;
    roleExists: (roleUuid: string, trx?: Knex) => Promise<boolean>;
    applyServiceAccountProjectMemberships: (
        userId: number,
        userUuid: string,
        builder: AbilityBuilder<MemberAbility>,
        trx?: Knex,
    ) => Promise<void>;
    generateUserAbilityBuilder: (
        user: DbUserDetails,
        trx?: Knex,
    ) => Promise<{
        abilityBuilder: AbilityBuilder<MemberAbility>;
    }>;
};

const lightdashConfig = {
    mode: LightdashMode.DEFAULT,
    auth: {
        pat: { enabled: false, allowedOrgRoles: [] },
    },
    license: {},
    customRoles: { enabled: false },
    rudder: {},
} as unknown as LightdashConfig;

const featureFlagModel = {
    get: vi.fn(async () => ({ enabled: false })),
} as unknown as FeatureFlagModel;

const userDetails: DbUserDetails = {
    user_id: 1,
    user_uuid: 'service-account-user',
    first_name: 'Service',
    last_name: 'Account',
    created_at: new Date('2024-01-01'),
    is_tracking_anonymized: false,
    is_marketing_opted_in: false,
    avatar_gradient: null,
    avatar_content_hash: null,
    email: 'service-account@example.com',
    organization_uuid: 'org-1',
    organization_name: 'Org 1',
    organization_created_at: new Date('2024-01-01'),
    organization_id: 10,
    is_setup_complete: true,
    role: OrganizationMemberRole.MEMBER,
    role_uuid: undefined,
    is_active: true,
    is_internal: true,
    timezone: null,
    updated_at: new Date('2024-01-01'),
};

const createUserModel = (projectCount = 125): TestableUserModel => {
    const model = new UserModel({
        database: vi.fn() as unknown as Knex,
        lightdashConfig,
        featureFlagModel,
    }) as unknown as TestableUserModel;

    model.hasAuthentication = vi.fn(async () => true);
    model.getUserProjectRoles = vi.fn(async () => []);
    model.getTrainingProjects = vi.fn(async () => []);
    model.getOrganizationTrainingProject = vi.fn(async () => undefined);
    model.getUserGroupProjectRoles = vi.fn(async () => []);
    model.getOrganizationExtraRoleUuids = vi.fn(async () => []);
    model.findServiceAccountByUserUuid = vi.fn(async (userUuid) => ({
        uuid: 'service-account',
        description: 'Service account',
        scopes: [ServiceAccountScope.SYSTEM_MEMBER],
        organizationUuid: 'org-1',
        expiresAt: null,
    }));
    model.customRoleScopes = vi.fn(async () => ({
        'custom-role': ['view:Dashboard'],
    }));
    model.applyServiceAccountProjectMemberships = vi.fn(
        async (_userId, userUuid, builder) => {
            Array.from(
                { length: projectCount },
                (_, i) => `project-${i}`,
            ).forEach((projectUuid) => {
                projectMemberAbilities[ProjectMemberRole.ADMIN](
                    {
                        projectUuid,
                        role: ProjectMemberRole.ADMIN,
                        userUuid,
                    },
                    builder,
                );
            });
        },
    );

    return model;
};

const expectCollapsedDashboardProjectRule = (
    rules: AbilityBuilder<MemberAbility>['rules'],
) => {
    const dashboardRule = rules.find(
        (rule: RawRuleOf<MemberAbility>) =>
            rule.subject === 'Dashboard' &&
            rule.action === 'view' &&
            Boolean(
                (
                    rule.conditions as
                        | Record<string, { $in?: string[] }>
                        | undefined
                )?.projectUuid?.$in,
            ),
    );

    if (!dashboardRule) {
        throw new Error(
            'Expected service account Dashboard rule to be collapsed',
        );
    }

    expect(
        (dashboardRule.conditions as Record<string, { $in: string[] }>)
            .projectUuid.$in,
    ).toHaveLength(125);
};

const loadUserModelWithSessionUserCache = async () => {
    const entries = new Map<string, SessionUser>();
    const sessionUserCache = {
        get: vi.fn((key: string) => entries.get(key)),
        set: vi.fn((key: string, value: SessionUser) =>
            entries.set(key, value),
        ),
        keys: vi.fn(() => Array.from(entries.keys())),
        del: vi.fn((key: string) => entries.delete(key)),
        flushAll: vi.fn(),
    };

    vi.resetModules();
    vi.doMock('node-cache', () => ({
        default: function NodeCache() {
            return sessionUserCache;
        },
    }));

    const { UserModel: CachedUserModel } = await import('./UserModel');
    return { CachedUserModel, entries, sessionUserCache };
};

describe('UserModel', () => {
    it('creates a passwordless user without a password login', async () => {
        const insertUser = vi.fn(() => ({
            returning: vi.fn(async () => [
                {
                    user_id: 1,
                    user_uuid: 'passwordless-user',
                },
            ]),
        }));
        const insertEmail = vi.fn(async () => undefined);
        const findDuplicateEmails = vi.fn(async () => []);
        const transactionClient = vi.fn((tableName: string) => {
            if (tableName === UserTableName) {
                return { insert: insertUser };
            }
            if (tableName === EmailTableName) {
                return {
                    where: findDuplicateEmails,
                    insert: insertEmail,
                };
            }
            throw new Error(`Unexpected table ${tableName}`);
        }) as unknown as Knex.Transaction;
        const database = Object.assign(vi.fn(), {
            transaction: vi.fn(
                async (callback: (trx: Knex.Transaction) => Promise<unknown>) =>
                    callback(transactionClient),
            ),
        }) as unknown as Knex;
        const model = new UserModel({
            database,
            lightdashConfig,
            featureFlagModel,
        });
        const createdUser: LightdashUser = {
            ...mapDbUserDetailsToLightdashUser(
                {
                    ...userDetails,
                    user_id: 1,
                    user_uuid: 'passwordless-user',
                    first_name: '',
                    last_name: '',
                    email: 'passwordless@example.com',
                },
                false,
            ),
        };
        vi.spyOn(model, 'getUserDetailsByUuid').mockResolvedValue(createdUser);

        await model.createUser({
            firstName: '',
            lastName: '',
            email: 'passwordless@example.com',
        });

        expect(insertUser).toHaveBeenCalledWith(
            expect.objectContaining({
                first_name: '',
                last_name: '',
                is_active: true,
                is_setup_complete: true,
            }),
        );
        expect(insertEmail).toHaveBeenCalledWith({
            user_id: 1,
            email: 'passwordless@example.com',
            is_primary: true,
        });
        expect(transactionClient).not.toHaveBeenCalledWith(
            PasswordLoginTableName,
        );
    });

    it('inserts a password login when upserting a passwordless user password', async () => {
        const merge = vi.fn(async () => undefined);
        const onConflict = vi.fn(() => ({ merge }));
        const insert = vi.fn(() => ({ onConflict }));
        const first = vi.fn(async () => ({ user_id: 1 }));
        const where = vi.fn(() => ({ first }));
        const database = vi.fn((tableName: string) => {
            if (tableName === PasswordLoginTableName) {
                return { insert };
            }
            if (tableName === UserTableName) {
                return { where };
            }
            throw new Error(`Unexpected table ${tableName}`);
        }) as unknown as Knex;
        const model = new UserModel({
            database,
            lightdashConfig,
            featureFlagModel,
        });

        await model.upsertPassword('passwordless-user', 'new-password1!');

        expect(insert).toHaveBeenCalledWith({
            user_id: 1,
            password_hash: expect.any(String),
        });
        expect(onConflict).toHaveBeenCalledWith('user_id');
        expect(merge).toHaveBeenCalledOnce();
    });

    it.each([
        { firstName: '', lastName: '' },
        { firstName: 'José', lastName: 'Müller' },
    ])('preserves names during passwordless activation: %j', async (names) => {
        const update = vi.fn(() => ({
            returning: vi.fn(async () => [{ user_id: 1 }]),
        }));
        const where = vi.fn(() => ({ update }));
        const transactionClient = vi.fn((tableName: string) => {
            if (tableName === UserTableName) {
                return { where };
            }
            throw new Error(`Unexpected table ${tableName}`);
        }) as unknown as Knex.Transaction;
        const database = Object.assign(vi.fn(), {
            transaction: vi.fn(
                async (callback: (trx: Knex.Transaction) => Promise<unknown>) =>
                    callback(transactionClient),
            ),
        }) as unknown as Knex;
        const model = new UserModel({
            database,
            lightdashConfig,
            featureFlagModel,
        });
        const activatedUser = mapDbUserDetailsToLightdashUser(
            {
                ...userDetails,
                first_name: names.firstName,
                last_name: names.lastName,
            },
            false,
        );
        vi.spyOn(model, 'getUserDetailsByUuid').mockResolvedValue(
            activatedUser,
        );

        await expect(
            model.activateUserWithoutPassword(userDetails.user_uuid),
        ).resolves.toEqual(activatedUser);

        expect(activatedUser.isActive).toBe(true);
        expect(update).toHaveBeenCalledWith({
            updated_at: expect.any(Date),
        });
        expect(transactionClient).not.toHaveBeenCalledWith(
            PasswordLoginTableName,
        );
    });

    it.each([
        [
            'keeps names a returning user already saved',
            { first_name: 'Ana', last_name: 'Lee' },
            { updated_at: expect.any(Date) },
        ],
        [
            'fills only the blank name from the identity provider',
            { first_name: ' ', last_name: 'Lee' },
            { first_name: 'Google', updated_at: expect.any(Date) },
        ],
    ])(
        'activates an invited OpenID user and %s',
        async (_name, savedNames, expectedUpdate) => {
            const first = vi.fn(async () => savedNames);
            const update = vi.fn(() => ({
                returning: vi.fn(async () => [{ user_id: 1 }]),
            }));
            const insert = vi.fn(() => ({
                returning: vi.fn(async () => []),
            }));
            const transactionClient = vi.fn((tableName: string) => {
                if (tableName === UserTableName) {
                    return {
                        select: vi.fn(() => ({
                            where: vi.fn(() => ({ first })),
                        })),
                        where: vi.fn(() => ({ update })),
                    };
                }
                if (tableName === OpenIdIdentitiesTableName) {
                    return { insert };
                }
                throw new Error(`Unexpected table ${tableName}`);
            }) as unknown as Knex.Transaction;
            const database = Object.assign(vi.fn(), {
                transaction: vi.fn(
                    async (
                        callback: (trx: Knex.Transaction) => Promise<unknown>,
                    ) => callback(transactionClient),
                ),
            }) as unknown as Knex;
            const model = new UserModel({
                database,
                lightdashConfig,
                featureFlagModel,
            });
            vi.spyOn(model, 'getUserDetailsByUuid').mockResolvedValue(
                mapDbUserDetailsToLightdashUser(userDetails, false),
            );

            await model.activateUser(userDetails.user_uuid, {
                openId: {
                    issuer: 'https://accounts.google.com',
                    issuerType: OpenIdIdentityIssuerType.GOOGLE,
                    subject: 'google-subject',
                    email: 'ana@example.com',
                    firstName: 'Google',
                    lastName: 'Name',
                },
            });

            expect(update).toHaveBeenCalledWith(expectedUpdate);
            expect(insert).toHaveBeenCalledWith(
                expect.objectContaining({ subject: 'google-subject' }),
            );
        },
    );

    it('collapses legacy service account project membership rules before returning the ability builder', async () => {
        const model = createUserModel();

        const { abilityBuilder } =
            await model.generateUserAbilityBuilder(userDetails);
        const ability = abilityBuilder.build();

        const singleProject =
            await createUserModel(1).generateUserAbilityBuilder(userDetails);
        expect(abilityBuilder.rules).toHaveLength(
            singleProject.abilityBuilder.rules.length,
        );
        expectCollapsedDashboardProjectRule(abilityBuilder.rules);
        expect(
            ability.can(
                'view',
                subject('OrganizationMemberProfile', {
                    organizationUuid: 'org-1',
                }),
            ),
        ).toBe(true);
        expect(
            ability.can(
                'view',
                subject('OrganizationMemberProfile', {
                    organizationUuid: 'other-org',
                }),
            ),
        ).toBe(false);
    });

    it('collapses custom-role service account project membership rules before returning the ability builder', async () => {
        const model = createUserModel();

        const { abilityBuilder } = await model.generateUserAbilityBuilder({
            ...userDetails,
            role_uuid: 'custom-role',
        });

        expect(model.customRoleScopes).toHaveBeenCalledWith(
            ['custom-role'],
            expect.anything(),
        );
        expect(model.findServiceAccountByUserUuid).not.toHaveBeenCalled();
        const singleProject = await createUserModel(
            1,
        ).generateUserAbilityBuilder({
            ...userDetails,
            role_uuid: 'custom-role',
        });
        expect(abilityBuilder.rules).toHaveLength(
            singleProject.abilityBuilder.rules.length,
        );
        expectCollapsedDashboardProjectRule(abilityBuilder.rules);
    });

    describe('extra custom roles (role sets)', () => {
        const humanDetails: DbUserDetails = {
            ...userDetails,
            user_uuid: 'human-user',
            is_internal: false,
            role: OrganizationMemberRole.VIEWER,
            role_uuid: undefined,
        };

        const createHumanModel = () => {
            const model = new UserModel({
                database: vi.fn() as unknown as Knex,
                lightdashConfig: {
                    ...lightdashConfig,
                    customRoles: { enabled: true },
                } as LightdashConfig,
                featureFlagModel: {
                    get: vi.fn(
                        async ({
                            featureFlagId,
                        }: {
                            featureFlagId: string;
                        }) => ({
                            // Every flag off: Learn needs none of them.
                            id: featureFlagId,
                            enabled: false,
                        }),
                    ),
                } as unknown as FeatureFlagModel,
            }) as unknown as TestableUserModel;
            model.hasAuthentication = vi.fn(async () => true);
            model.getTrainingProjects = vi.fn(async () => []);
            model.getOrganizationTrainingProject = vi.fn(async () => undefined);
            model.getUserProjectRoles = vi.fn(async () => [
                {
                    projectUuid: 'project-1',
                    role: ProjectMemberRole.VIEWER,
                    userUuid: humanDetails.user_uuid,
                    roleUuid: undefined,
                    extraRoleUuids: ['project-extra'],
                },
            ]) as unknown as TestableUserModel['getUserProjectRoles'];
            model.getUserGroupProjectRoles = vi.fn(async () => []);
            model.getOrganizationExtraRoleUuids = vi.fn(async () => [
                'org-extra',
            ]);
            model.customRoleScopes = vi.fn(async () => ({
                'org-extra': ['manage:Organization'],
                'project-extra': ['manage:SqlRunner'],
            }));
            model.findServiceAccountByUserUuid = vi.fn(async () => undefined);
            model.applyServiceAccountProjectMemberships = vi.fn(async () => {});
            return model;
        };

        it('grants trainee scopes with every feature flag off', async () => {
            const model = createHumanModel();
            model.getTrainingProjects = vi.fn(async () => [
                {
                    projectUuid: 'training-copy',
                    projectType: ProjectType.PREVIEW,
                    createdByUserUuid: humanDetails.user_uuid,
                },
            ]);
            const { abilityBuilder } =
                await model.generateUserAbilityBuilder(humanDetails);
            expect(model.getTrainingProjects).toHaveBeenCalledOnce();
            expect(
                abilityBuilder.build().can(
                    'manage',
                    subject('PinnedItems', {
                        organizationUuid: humanDetails.organization_uuid,
                        projectUuid: 'training-copy',
                    }),
                ),
            ).toBe(true);
        });

        it.each([false, true])(
            'grants training access only with the organization Learn scope (granted: %s)',
            async (canViewLearn) => {
                const model = createHumanModel();
                model.customRoleScopes = vi.fn(async () => ({
                    'learner-role': [
                        'view:OrganizationMemberProfile',
                        ...(canViewLearn ? ['view:Learn'] : []),
                    ],
                    'org-extra': [],
                    'project-extra': [],
                }));
                model.getTrainingProjects = vi.fn(async () => [
                    {
                        projectUuid: 'training-project',
                        projectType: ProjectType.TRAINING,
                        createdByUserUuid: null,
                    },
                    {
                        projectUuid: 'training-copy',
                        projectType: ProjectType.PREVIEW,
                        createdByUserUuid: humanDetails.user_uuid,
                    },
                ]);
                const { abilityBuilder } =
                    await model.generateUserAbilityBuilder({
                        ...humanDetails,
                        role_uuid: 'learner-role',
                    });
                const ability = abilityBuilder.build();
                for (const projectUuid of [
                    'training-project',
                    'training-copy',
                ]) {
                    expect(
                        ability.can(
                            'view',
                            subject('Project', { projectUuid }),
                        ),
                    ).toBe(canViewLearn);
                }
                expect(
                    ability.can(
                        'manage',
                        subject('SavedChart', { projectUuid: 'training-copy' }),
                    ),
                ).toBe(canViewLearn);
                if (!canViewLearn) {
                    expect(
                        ability.rules.some((rule) =>
                            ['training-project', 'training-copy'].includes(
                                rule.conditions?.projectUuid,
                            ),
                        ),
                    ).toBe(false);
                }
            },
        );

        it('grants the trainee layer on the org training project only', async () => {
            const model = createHumanModel();
            model.getTrainingProjects = vi.fn(async () => [
                {
                    projectUuid: 'training-project',
                    projectType: ProjectType.TRAINING,
                    createdByUserUuid: 'someone-else',
                },
                {
                    projectUuid: 'training-copy',
                    projectType: ProjectType.PREVIEW,
                    createdByUserUuid: humanDetails.user_uuid,
                },
            ]);

            const { abilityBuilder } =
                await model.generateUserAbilityBuilder(humanDetails);
            const ability = abilityBuilder.build();

            expect(model.getTrainingProjects).toHaveBeenCalledWith(
                humanDetails.organization_id,
                humanDetails.user_uuid,
                undefined,
                expect.anything(),
            );
            // the learner's own copy of the training project gets the layer too
            expect(
                ability.can(
                    'manage',
                    subject('PinnedItems', { projectUuid: 'training-copy' }),
                ),
            ).toBe(true);
            // a viewer can pin, save and run SQL in their own copy
            (
                [
                    ['manage', 'PinnedItems'],
                    ['manage', 'SavedChart'],
                    ['manage', 'SqlRunner'],
                    ['manage', 'Validation'],
                ] as const
            ).forEach(([action, subjectName]) => {
                expect(
                    ability.can(
                        action,
                        subject(subjectName, {
                            projectUuid: 'training-copy',
                        }),
                    ),
                ).toBe(true);
            });
            // the shared training project itself is read-only for them:
            // browsable, so the library and the seed can be opened, but a
            // write there would be cloned into every other learner's copy
            expect(
                ability.can(
                    'view',
                    subject('Project', { projectUuid: 'training-project' }),
                ),
            ).toBe(true);
            (
                [
                    ['manage', 'PinnedItems'],
                    ['manage', 'SavedChart'],
                    ['manage', 'SqlRunner'],
                    ['manage', 'AiAgent'],
                    ['create', 'DashboardComments'],
                ] as const
            ).forEach(([action, subjectName]) => {
                expect({
                    action,
                    subjectName,
                    can: ability.can(
                        action,
                        subject(subjectName, {
                            projectUuid: 'training-project',
                        }),
                    ),
                }).toEqual({ action, subjectName, can: false });
            });
            // but not on their real project
            expect(
                ability.can(
                    'manage',
                    subject('PinnedItems', { projectUuid: 'project-1' }),
                ),
            ).toBe(false);
            // and never the excluded scopes on the training project
            (
                [
                    ['delete', 'Project'],
                    ['update', 'Project'],
                    ['manage', 'CompileProject'],
                    ['manage', 'ScheduledDeliveries'],
                    ['manage', 'ExternalConnection'],
                ] as const
            ).forEach(([action, subjectName]) => {
                expect({
                    action,
                    subjectName,
                    can: ability.can(
                        action,
                        subject(subjectName, {
                            projectUuid: 'training-project',
                        }),
                    ),
                }).toEqual({ action, subjectName, can: false });
            });
        });

        describe('org admin on the shared training project', () => {
            const adminDetails: DbUserDetails = {
                ...humanDetails,
                role: OrganizationMemberRole.ADMIN,
            };
            const lockedWrites = [
                ['create', 'SavedChart'],
                ['update', 'SavedChart'],
                ['delete', 'SavedChart'],
                ['manage', 'SavedChart'],
                ['update', 'Dashboard'],
                ['delete', 'Dashboard'],
                ['manage', 'Dashboard'],
                ['update', 'Space'],
                ['delete', 'Space'],
                ['manage', 'Space'],
            ] as const;
            const trainingSubject = (
                subjectName: (typeof lockedWrites)[number][1],
            ) =>
                subject(subjectName, {
                    organizationUuid: adminDetails.organization_uuid,
                    projectUuid: 'training-project',
                });

            it('can view but not write, and can still delete the project', async () => {
                const model = createHumanModel();
                model.getTrainingProjects = vi.fn(async () => [
                    {
                        projectUuid: 'training-project',
                        projectType: ProjectType.TRAINING,
                        createdByUserUuid: adminDetails.user_uuid,
                    },
                    {
                        projectUuid: 'training-copy',
                        projectType: ProjectType.PREVIEW,
                        createdByUserUuid: adminDetails.user_uuid,
                    },
                ]);

                const { abilityBuilder } =
                    await model.generateUserAbilityBuilder(adminDetails);
                const ability = abilityBuilder.build();

                lockedWrites.forEach(([action, subjectName]) => {
                    expect({
                        action,
                        subjectName,
                        can: ability.can(action, trainingSubject(subjectName)),
                    }).toEqual({ action, subjectName, can: false });
                });
                (['SavedChart', 'Dashboard', 'Space'] as const).forEach(
                    (subjectName) => {
                        expect({
                            subjectName,
                            can: ability.can(
                                'view',
                                subject(subjectName, {
                                    organizationUuid:
                                        adminDetails.organization_uuid,
                                    projectUuid: 'training-project',
                                    isPrivate: false,
                                    inheritsFromOrgOrProject: true,
                                    access: [],
                                }),
                            ),
                        }).toEqual({ subjectName, can: true });
                    },
                );
                expect(
                    ability.can(
                        'delete',
                        subject('Project', {
                            organizationUuid: adminDetails.organization_uuid,
                            projectUuid: 'training-project',
                            type: ProjectType.TRAINING,
                        }),
                    ),
                ).toBe(true);
                // their own copy and real projects are unaffected
                ['training-copy', 'another-project'].forEach((projectUuid) => {
                    expect({
                        projectUuid,
                        can: ability.can(
                            'manage',
                            subject('SavedChart', {
                                organizationUuid:
                                    adminDetails.organization_uuid,
                                projectUuid,
                            }),
                        ),
                    }).toEqual({ projectUuid, can: true });
                });
            });

            it('reads the training project from the user row, not the database', async () => {
                const model = createHumanModel();
                model.getTrainingProjects = vi.fn(
                    async (_organizationId, _userUuid, training) =>
                        training
                            ? [
                                  {
                                      projectUuid: training.project_uuid,
                                      projectType: ProjectType.TRAINING,
                                      createdByUserUuid:
                                          training.created_by_user_uuid,
                                  },
                              ]
                            : [],
                );

                const { abilityBuilder } =
                    await model.generateUserAbilityBuilder({
                        ...adminDetails,
                        training_project_uuid: 'training-project',
                        training_project_created_by_user_uuid:
                            adminDetails.user_uuid,
                    });
                const ability = abilityBuilder.build();

                expect(
                    model.getOrganizationTrainingProject,
                ).not.toHaveBeenCalled();
                lockedWrites.forEach(([action, subjectName]) => {
                    expect({
                        action,
                        subjectName,
                        can: ability.can(action, trainingSubject(subjectName)),
                    }).toEqual({ action, subjectName, can: false });
                });
            });

            it('reads nothing when the user row says the org has no training project', async () => {
                const model = createHumanModel();

                await model.generateUserAbilityBuilder({
                    ...adminDetails,
                    training_project_uuid: null,
                    training_project_created_by_user_uuid: null,
                });

                expect(
                    model.getOrganizationTrainingProject,
                ).not.toHaveBeenCalled();
            });

            it('stays locked for a role that can edit content but not view Learn', async () => {
                const model = createHumanModel();
                model.getOrganizationTrainingProject = vi.fn(async () => ({
                    project_uuid: 'training-project',
                    created_by_user_uuid: adminDetails.user_uuid,
                }));
                model.customRoleScopes = vi.fn(async () => ({
                    'editor-role': [
                        'manage:SavedChart',
                        'manage:Dashboard',
                        'manage:Space',
                    ],
                    'org-extra': [],
                    'project-extra': [],
                }));

                const { abilityBuilder } =
                    await model.generateUserAbilityBuilder({
                        ...adminDetails,
                        role_uuid: 'editor-role',
                    });
                const ability = abilityBuilder.build();

                expect(model.getTrainingProjects).not.toHaveBeenCalled();
                lockedWrites.forEach(([action, subjectName]) => {
                    expect({
                        action,
                        subjectName,
                        can: ability.can(action, trainingSubject(subjectName)),
                    }).toEqual({ action, subjectName, can: false });
                });
                expect(
                    ability.can(
                        'manage',
                        subject('SavedChart', {
                            organizationUuid: adminDetails.organization_uuid,
                            projectUuid: 'another-project',
                        }),
                    ),
                ).toBe(true);
            });
        });

        it("grants the sandbox deploy scopes on the learner's copy only", async () => {
            const model = createHumanModel();
            model.getTrainingProjects = vi.fn(async () => [
                {
                    projectUuid: 'training',
                    projectType: ProjectType.TRAINING,
                    createdByUserUuid: null,
                },
                {
                    projectUuid: 'copy',
                    projectType: ProjectType.PREVIEW,
                    createdByUserUuid: humanDetails.user_uuid,
                },
            ]);

            const { abilityBuilder } =
                await model.generateUserAbilityBuilder(humanDetails);
            const ability = abilityBuilder.build();

            expect(
                ability.can(
                    'manage',
                    subject('DeployProject', {
                        projectUuid: 'copy',
                        type: 'PREVIEW',
                        createdByUserUuid: humanDetails.user_uuid,
                    }),
                ),
            ).toBe(true);
            expect(
                ability.can(
                    'manage',
                    subject('DeployProject', {
                        projectUuid: 'training',
                        type: 'TRAINING',
                        createdByUserUuid: null,
                    }),
                ),
            ).toBe(false);
            // The job grant is bound to the copy, not handed out globally.
            expect(
                ability.can(
                    'create',
                    subject('Job', {
                        organizationUuid: humanDetails.organization_uuid,
                        projectUuid: 'copy',
                    }),
                ),
            ).toBe(true);
            ['training', 'someone-elses-project'].forEach((projectUuid) => {
                expect(
                    ability.can(
                        'create',
                        subject('Job', {
                            organizationUuid: humanDetails.organization_uuid,
                            projectUuid,
                        }),
                    ),
                ).toBe(false);
            });
        });

        it('unions org and project extra roles into a human user ability', async () => {
            const model = createHumanModel();

            const { abilityBuilder } =
                await model.generateUserAbilityBuilder(humanDetails);
            const ability = abilityBuilder.build();

            expect(model.customRoleScopes).toHaveBeenCalledWith(
                expect.arrayContaining(['org-extra', 'project-extra']),
                expect.anything(),
            );
            // base viewer ability kept
            expect(
                ability.can(
                    'view',
                    subject('OrganizationMemberProfile', {
                        organizationUuid: humanDetails.organization_uuid,
                    }),
                ),
            ).toBe(true);
            // extra org role adds manage:Organization (a viewer cannot)
            expect(
                ability.can(
                    'manage',
                    subject('Organization', {
                        organizationUuid: humanDetails.organization_uuid,
                    }),
                ),
            ).toBe(true);
            // extra project role adds manage:SqlRunner in that project only
            expect(
                ability.can(
                    'manage',
                    subject('SqlRunner', { projectUuid: 'project-1' }),
                ),
            ).toBe(true);
            expect(
                ability.can(
                    'manage',
                    subject('SqlRunner', { projectUuid: 'project-2' }),
                ),
            ).toBe(false);
        });

        it('applies org extra roles to a legacy-scopes service account', async () => {
            const model = createUserModel();
            model.getOrganizationExtraRoleUuids = vi.fn(async () => [
                'org-extra',
            ]);
            model.customRoleScopes = vi.fn(async () => ({
                'org-extra': ['manage:Organization'],
            }));

            const { abilityBuilder } =
                await model.generateUserAbilityBuilder(userDetails);

            expect(
                abilityBuilder.build().can(
                    'manage',
                    subject('Organization', {
                        organizationUuid: userDetails.organization_uuid,
                    }),
                ),
            ).toBe(true);
        });
    });

    describe('customRoleScopes (loader)', () => {
        // Table-scoped fake trx: avoids knex-mock-client's global tracker,
        // whose SQL-substring matcher can't tell "roles" from "scoped_roles".
        const createScopedRolesTrx = (
            scopedRolesRows: { role_uuid: string; scope_name: string }[],
        ) =>
            vi.fn((tableName: string) => {
                if (tableName === ScopedRolesTableName) {
                    return {
                        select: () => ({
                            whereIn: async () => scopedRolesRows,
                        }),
                    };
                }
                throw new Error(`Unexpected table ${tableName}`);
            }) as unknown as Knex;

        const createRawUserModel = (
            scopedRolesRows: { role_uuid: string; scope_name: string }[],
        ) =>
            new UserModel({
                database: createScopedRolesTrx(scopedRolesRows),
                lightdashConfig,
                featureFlagModel,
            }) as unknown as TestableUserModel;

        // Only scoped_roles rows drive this map: an existing role with zero
        // rows and a missing/unknown roleUuid are indistinguishable here —
        // both produce no entry. Distinguishing them is the narrow job of
        // `roleExists`, scoped to the human primary-org-role check only.
        it('omits a role with zero scoped_roles rows entirely, rather than an empty list', async () => {
            const model = createRawUserModel([]);

            const result = await model.customRoleScopes(['empty-role']);

            expect(result).toEqual({});
            expect(
                Object.prototype.hasOwnProperty.call(result, 'empty-role'),
            ).toBe(false);
        });

        it('omits a missing/unknown roleUuid entirely, rather than an empty list', async () => {
            const model = createRawUserModel([]);

            const result = await model.customRoleScopes(['unknown-role']);

            expect(result).toEqual({});
            expect(
                Object.prototype.hasOwnProperty.call(result, 'unknown-role'),
            ).toBe(false);
        });

        it('still returns the stored scopes for a role that has them', async () => {
            const model = createRawUserModel([
                { role_uuid: 'scoped-role', scope_name: 'view:Dashboard' },
                { role_uuid: 'scoped-role', scope_name: 'manage:Space' },
            ]);

            await expect(
                model.customRoleScopes(['scoped-role']),
            ).resolves.toEqual({
                'scoped-role': ['view:Dashboard', 'manage:Space'],
            });
        });
    });

    describe('roleExists', () => {
        const createRolesTrx = (rolesRows: { role_uuid: string }[]) =>
            vi.fn((tableName: string) => {
                if (tableName === RolesTableName) {
                    return {
                        select: () => ({
                            where: () => ({
                                first: async () => rolesRows[0],
                            }),
                        }),
                    };
                }
                throw new Error(`Unexpected table ${tableName}`);
            }) as unknown as Knex;

        const createRawUserModel = (rolesRows: { role_uuid: string }[]) =>
            new UserModel({
                database: createRolesTrx(rolesRows),
                lightdashConfig,
                featureFlagModel,
            }) as unknown as TestableUserModel;

        it('resolves true for an existing role uuid', async () => {
            const model = createRawUserModel([{ role_uuid: 'exists' }]);

            await expect(model.roleExists('exists')).resolves.toBe(true);
        });

        it('resolves false for a missing/unknown role uuid', async () => {
            const model = createRawUserModel([]);

            await expect(model.roleExists('missing')).resolves.toBe(false);
        });
    });

    describe('org custom role PAT scope authority (pat-scope-authoritative flag)', () => {
        const orgCustomRoleUuid = 'org-custom-role';
        const patHumanDetails: DbUserDetails = {
            ...userDetails,
            user_uuid: 'pat-human-user',
            is_internal: false,
            role: OrganizationMemberRole.MEMBER,
            role_uuid: orgCustomRoleUuid,
        };

        const patLightdashConfig = {
            ...lightdashConfig,
            auth: {
                pat: {
                    enabled: true,
                    allowedOrgRoles: [OrganizationMemberRole.MEMBER],
                },
            },
            customRoles: { enabled: true },
            license: { licenseKey: 'test-license-key' },
        } as unknown as LightdashConfig;

        const createFeatureFlagModelFor = (
            patScopeAuthoritative: boolean,
        ): FeatureFlagModel =>
            ({
                get: vi.fn(async ({ featureFlagId }) => ({
                    id: featureFlagId,
                    enabled:
                        featureFlagId ===
                        CommercialFeatureFlags.PatScopeAuthoritative
                            ? patScopeAuthoritative
                            : false,
                })),
            }) as unknown as FeatureFlagModel;

        const createPatHumanModel = (
            patScopeAuthoritative: boolean,
            roleScopes: string[],
        ) => {
            const model = new UserModel({
                database: vi.fn() as unknown as Knex,
                lightdashConfig: patLightdashConfig,
                featureFlagModel: createFeatureFlagModelFor(
                    patScopeAuthoritative,
                ),
            }) as unknown as TestableUserModel;
            model.hasAuthentication = vi.fn(async () => true);
            model.getUserProjectRoles = vi.fn(async () => []);
            model.getTrainingProjects = vi.fn(async () => []);
            model.getOrganizationTrainingProject = vi.fn(async () => undefined);
            model.getUserGroupProjectRoles = vi.fn(async () => []);
            model.getOrganizationExtraRoleUuids = vi.fn(async () => []);
            model.customRoleScopes = vi.fn(async () => ({
                [orgCustomRoleUuid]: roleScopes,
            }));
            model.findServiceAccountByUserUuid = vi.fn(async () => undefined);
            model.applyServiceAccountProjectMemberships = vi.fn(async () => {});
            return model;
        };

        it('flag off: a role that omits the scope still gets PAT from the config fallback', async () => {
            const model = createPatHumanModel(false, [
                'manage:OrganizationMemberProfile',
            ]);

            const { abilityBuilder } =
                await model.generateUserAbilityBuilder(patHumanDetails);

            expect(
                abilityBuilder.build().can('manage', 'PersonalAccessToken'),
            ).toBe(true);
        });

        it('flag on: the same role is denied PAT once the org opts in', async () => {
            const model = createPatHumanModel(true, [
                'manage:OrganizationMemberProfile',
            ]);

            const { abilityBuilder } =
                await model.generateUserAbilityBuilder(patHumanDetails);

            expect(
                abilityBuilder.build().can('manage', 'PersonalAccessToken'),
            ).toBe(false);
        });

        it('flag on + empty role: denied, with no system-role fallback', async () => {
            const model = createPatHumanModel(true, []);

            const { abilityBuilder } =
                await model.generateUserAbilityBuilder(patHumanDetails);
            const ability = abilityBuilder.build();

            expect(ability.can('manage', 'PersonalAccessToken')).toBe(false);
            // A system MEMBER role would grant this; its absence proves the
            // empty custom role did not fall back to the system role.
            expect(
                ability.can(
                    'view',
                    subject('OrganizationMemberProfile', {
                        organizationUuid: patHumanDetails.organization_uuid,
                    }),
                ),
            ).toBe(false);
        });

        // customRoleScopes only queries scoped_roles; roleExists separately
        // confirms the uuid is a real (not deleted/unknown) role via `roles`.
        const createExistingEmptyRoleTrx = () =>
            vi.fn((tableName: string) => {
                if (tableName === ScopedRolesTableName) {
                    return { select: () => ({ whereIn: async () => [] }) };
                }
                if (tableName === RolesTableName) {
                    return {
                        select: () => ({
                            where: () => ({
                                first: async () => ({
                                    role_uuid: orgCustomRoleUuid,
                                }),
                            }),
                        }),
                    };
                }
                throw new Error(`Unexpected table ${tableName}`);
            }) as unknown as Knex;

        it('end-to-end: flag on + an existing org custom role with zero scoped_roles rows denies PAT via the real loader, no system fallback', async () => {
            const model = new UserModel({
                database: createExistingEmptyRoleTrx(),
                lightdashConfig: patLightdashConfig,
                featureFlagModel: createFeatureFlagModelFor(true),
            }) as unknown as TestableUserModel;
            model.hasAuthentication = vi.fn(async () => true);
            model.getUserProjectRoles = vi.fn(async () => []);
            model.getTrainingProjects = vi.fn(async () => []);
            model.getOrganizationTrainingProject = vi.fn(async () => undefined);
            model.getUserGroupProjectRoles = vi.fn(async () => []);
            model.getOrganizationExtraRoleUuids = vi.fn(async () => []);
            model.findServiceAccountByUserUuid = vi.fn(async () => undefined);
            model.applyServiceAccountProjectMemberships = vi.fn(async () => {});

            const { abilityBuilder } =
                await model.generateUserAbilityBuilder(patHumanDetails);
            const ability = abilityBuilder.build();

            expect(ability.can('manage', 'PersonalAccessToken')).toBe(false);
            expect(
                ability.can(
                    'view',
                    subject('OrganizationMemberProfile', {
                        organizationUuid: patHumanDetails.organization_uuid,
                    }),
                ),
            ).toBe(false);
        });

        it('end-to-end: flag off + the same existing empty org custom role still falls back to the system role (legacy behavior preserved)', async () => {
            const model = new UserModel({
                database: createExistingEmptyRoleTrx(),
                lightdashConfig: patLightdashConfig,
                featureFlagModel: createFeatureFlagModelFor(false),
            }) as unknown as TestableUserModel;
            model.hasAuthentication = vi.fn(async () => true);
            model.getUserProjectRoles = vi.fn(async () => []);
            model.getTrainingProjects = vi.fn(async () => []);
            model.getOrganizationTrainingProject = vi.fn(async () => undefined);
            model.getUserGroupProjectRoles = vi.fn(async () => []);
            model.getOrganizationExtraRoleUuids = vi.fn(async () => []);
            model.findServiceAccountByUserUuid = vi.fn(async () => undefined);
            model.applyServiceAccountProjectMemberships = vi.fn(async () => {});

            const { abilityBuilder } =
                await model.generateUserAbilityBuilder(patHumanDetails);
            const ability = abilityBuilder.build();

            // System MEMBER abilities, including config-granted PAT: the
            // narrow empty-role check never ran (flag off), so the missing
            // scopes entry falls back exactly like it always has on main.
            expect(ability.can('manage', 'PersonalAccessToken')).toBe(true);
            expect(
                ability.can(
                    'view',
                    subject('OrganizationMemberProfile', {
                        organizationUuid: patHumanDetails.organization_uuid,
                    }),
                ),
            ).toBe(true);
        });
    });

    describe('empty existing role still falls back everywhere except the flagged human primary org role', () => {
        it('a service account bound to an existing role with zero scoped_roles rows still falls back to legacy service_accounts.scopes', async () => {
            const model = createUserModel();
            // Restored loader semantics: an existing role with no
            // scoped_roles rows has no entry, same as an unknown uuid.
            model.customRoleScopes = vi.fn(async () => ({}));

            const { abilityBuilder } = await model.generateUserAbilityBuilder({
                ...userDetails,
                role_uuid: 'custom-role',
            });
            const ability = abilityBuilder.build();

            // createUserModel()'s default findServiceAccountByUserUuid mock
            // returns legacy scopes: [SYSTEM_MEMBER], which grants this.
            expect(model.findServiceAccountByUserUuid).toHaveBeenCalled();
            expect(
                ability.can(
                    'view',
                    subject('OrganizationMemberProfile', {
                        organizationUuid: userDetails.organization_uuid,
                    }),
                ),
            ).toBe(true);
        });

        it('a project membership on an existing role with zero scoped_roles rows still falls back to projectMemberAbilities', async () => {
            const projectUuid = 'project-1';
            const rolesTrx = vi.fn((tableName: string) => {
                if (tableName === ProjectMembershipsTableName) {
                    return {
                        leftJoin: () => ({
                            select: () => ({
                                where: async () => [
                                    {
                                        project_id: 1,
                                        project_uuid: projectUuid,
                                        role: ProjectMemberRole.ADMIN,
                                        role_uuid: 'empty-project-role',
                                        project_type: ProjectType.DEFAULT,
                                        created_by_user_uuid: null,
                                    },
                                ],
                            }),
                        }),
                    };
                }
                if (tableName === ProjectMembershipCustomRolesTableName) {
                    return {
                        join: () => ({
                            where: () => ({
                                whereIn: () => ({
                                    select: () => ({
                                        orderBy: async () => [],
                                    }),
                                }),
                            }),
                        }),
                    };
                }
                throw new Error(`Unexpected table ${tableName}`);
            }) as unknown as Knex;

            const model = new UserModel({
                database: rolesTrx,
                lightdashConfig,
                featureFlagModel,
            }) as unknown as TestableUserModel;
            // Restored loader semantics: an existing role with no
            // scoped_roles rows has no entry, same as an unknown uuid.
            model.customRoleScopes = vi.fn(async () => ({}));

            const builder = new AbilityBuilder<MemberAbility>(Ability);
            await model.applyServiceAccountProjectMemberships(
                1,
                'sa-user',
                builder,
                rolesTrx,
            );
            const ability = builder.build();

            // ADMIN grants this via projectMemberAbilities: project custom
            // roles are untouched by the narrow human-primary-role check.
            expect(
                ability.can('manage', subject('DataApp', { projectUuid })),
            ).toBe(true);
        });
    });

    it('uses one transaction executor for every ability source', async () => {
        const model = createUserModel();
        const trx = vi.fn() as unknown as Knex;

        await model.generateUserAbilityBuilder(userDetails, trx);

        expect(model.hasAuthentication).toHaveBeenCalledWith(
            userDetails.user_uuid,
            trx,
        );
        expect(model.getUserProjectRoles).toHaveBeenCalledWith(
            userDetails.user_uuid,
            { trx },
        );
        expect(model.getUserGroupProjectRoles).toHaveBeenCalledWith(
            userDetails.user_id,
            userDetails.organization_id,
            userDetails.user_uuid,
            trx,
        );
        expect(model.getOrganizationExtraRoleUuids).toHaveBeenCalledWith(
            userDetails.user_id,
            userDetails.organization_id,
            trx,
        );
        expect(model.findServiceAccountByUserUuid).toHaveBeenCalledWith(
            userDetails.user_uuid,
            { trx },
        );
        expect(
            model.applyServiceAccountProjectMemberships,
        ).toHaveBeenCalledWith(
            userDetails.user_id,
            userDetails.user_uuid,
            expect.anything(),
            trx,
        );
    });

    describe('getUserByPrimaryEmailAndPassword', () => {
        const createThenableQuery = (rows: unknown[]) => {
            const query: unknown = new Proxy(
                {},
                {
                    get: (target, prop) => {
                        if (prop === 'then') {
                            return (resolve: (value: unknown[]) => unknown) =>
                                resolve(rows);
                        }
                        if (prop === 'first') {
                            return () => Promise.resolve(rows[0]);
                        }
                        if (prop in target) {
                            return Reflect.get(target, prop);
                        }
                        return () => query;
                    },
                },
            );
            return query;
        };

        it('performs a dummy password comparison when the user has no password login', async () => {
            const trx = vi.fn(() => createThenableQuery([]));
            const database = Object.assign(vi.fn(), {
                transaction: vi.fn(
                    async (callback: (transaction: Knex) => unknown) =>
                        callback(trx as unknown as Knex),
                ),
            }) as unknown as Knex;
            const model = new UserModel({
                database,
                lightdashConfig,
                featureFlagModel,
            });
            const compareSpy = vi
                .spyOn(bcrypt, 'compare')
                .mockResolvedValue(false as never);

            await expect(
                model.getUserByPrimaryEmailAndPassword(
                    'passwordless@example.com',
                    'password1!',
                ),
            ).rejects.toThrow(
                'No user found with email passwordless@example.com and password',
            );

            expect(compareSpy).toHaveBeenCalledWith(
                'password1!',
                expect.stringMatching(/^\$2b\$10\$/),
            );
            compareSpy.mockRestore();
        });

        it('uses the same error for an incorrect password', async () => {
            const update = vi.fn(async () => 1);
            const passwordLogin = {
                user_id: 1,
                password_hash: 'hash',
                created_at: new Date(),
                failed_attempt_count: 0,
                last_attempt_at: new Date(),
                blocked_until: null,
            };
            const trx = vi.fn(() => {
                const query = createThenableQuery([passwordLogin]) as {
                    update?: typeof update;
                };
                query.update = update;
                return query;
            });
            const database = Object.assign(vi.fn(), {
                transaction: vi.fn(
                    async (callback: (transaction: Knex) => unknown) =>
                        callback(trx as unknown as Knex),
                ),
            }) as unknown as Knex;
            const model = new UserModel({
                database,
                lightdashConfig,
                featureFlagModel,
            });
            vi.spyOn(bcrypt, 'compare').mockResolvedValue(false as never);

            await expect(
                model.getUserByPrimaryEmailAndPassword(
                    'passwordless@example.com',
                    'password1!',
                ),
            ).rejects.toThrow(
                'No user found with email passwordless@example.com and password',
            );
        });

        it.each([
            {
                name: 'with email set up',
                smtp: { host: 'smtp.example.com' },
                offersReset: true,
            },
            { name: 'without email', smtp: undefined, offersReset: false },
        ])(
            'blocks the account for 30 minutes on the fifth recent failed attempt $name',
            async ({ smtp, offersReset }) => {
                vi.useFakeTimers();
                vi.setSystemTime('2026-08-05T12:00:00.000Z');
                const update = vi.fn(async () => 1);
                const passwordLogin = {
                    user_id: 1,
                    password_hash: 'hash',
                    created_at: new Date(),
                    failed_attempt_count: 4,
                    last_attempt_at: new Date('2026-08-05T11:59:00.000Z'),
                    blocked_until: null,
                    user_uuid: 'locked-user-uuid',
                    organization_uuid: 'locked-org-uuid',
                };
                const trx = Object.assign(
                    vi.fn(() => {
                        const query = createThenableQuery([passwordLogin]) as {
                            update?: typeof update;
                        };
                        query.update = update;
                        return query;
                    }),
                    { raw: vi.fn() },
                );
                const database = Object.assign(vi.fn(), {
                    transaction: vi.fn(
                        async (callback: (transaction: Knex) => unknown) =>
                            callback(trx as unknown as Knex),
                    ),
                }) as unknown as Knex;
                const model = new UserModel({
                    database,
                    lightdashConfig: {
                        ...lightdashConfig,
                        smtp,
                    } as LightdashConfig,
                    featureFlagModel,
                });
                vi.spyOn(bcrypt, 'compare').mockResolvedValue(false as never);

                const error = await model
                    .getUserByPrimaryEmailAndPassword(
                        'user@example.com',
                        'wrong-password',
                    )
                    .catch((e) => e);
                expect(error).toBeInstanceOf(PasswordLoginLockStartedError);
                expect(error.message.includes('Reset your password')).toBe(
                    offersReset,
                );
                expect(error.target).toEqual({
                    userUuid: 'locked-user-uuid',
                    organizationUuid: 'locked-org-uuid',
                });

                expect(update).toHaveBeenCalledWith({
                    failed_attempt_count: 5,
                    last_attempt_at: new Date('2026-08-05T12:00:00.000Z'),
                    blocked_until: new Date('2026-08-05T12:30:00.000Z'),
                });
                vi.useRealTimers();
            },
        );
    });

    describe('updateUser', () => {
        let tracker: Tracker;
        let model: UserModel;

        beforeEach(() => {
            const database = knex({ client: MockClient, dialect: 'pg' });
            tracker = getTracker();
            model = new UserModel({
                database,
                lightdashConfig,
                featureFlagModel,
            });
            tracker.on.update(UserTableName).response([userDetails]);
            vi.spyOn(model, 'getUserDetailsByUuid').mockResolvedValue(
                mapDbUserDetailsToLightdashUser(userDetails, true),
            );
        });

        afterEach(() => {
            tracker.reset();
            vi.restoreAllMocks();
        });

        it.each([true, undefined])(
            'does not query warehouse credentials when isActive is %s',
            async (isActive) => {
                await model.updateUser(userDetails.user_uuid, undefined, {
                    firstName: 'Updated',
                    isActive,
                });

                expect(tracker.history.all).toHaveLength(1);
                expect(tracker.history.all[0].sql).toMatch(/^update "users"/);
                expect(tracker.history.all[0].bindings).toContain('Updated');
                expect(tracker.history.transactions).toHaveLength(1);
                expect(tracker.history.transactions[0]).toMatchObject({
                    state: 'committed',
                    queries: tracker.history.all,
                });
            },
        );

        it('deletes only the user agent credentials after the user update in one transaction', async () => {
            tracker.on.delete(UserWarehouseCredentialsTableName).response(1);

            await model.updateUser(userDetails.user_uuid, undefined, {
                isActive: false,
            });

            expect(tracker.history.all).toHaveLength(2);
            expect(tracker.history.all[0].sql).toMatch(/^update "users"/);
            expect(tracker.history.all[0].bindings).toContain(false);
            expect(tracker.history.delete).toHaveLength(1);
            expect(tracker.history.all[1]).toMatchObject({
                sql: 'delete from "user_warehouse_credentials" where "user_uuid" = $1 and "purpose" = $2',
                bindings: [
                    userDetails.user_uuid,
                    UserWarehouseCredentialPurpose.AI,
                ],
            });
            expect(tracker.history.transactions).toHaveLength(1);
            expect(tracker.history.transactions[0]).toMatchObject({
                state: 'committed',
                queries: tracker.history.all,
            });
        });

        it('rolls back the user update and propagates a credential deletion failure', async () => {
            const error = new Error('Credential deletion failed');
            tracker.on
                .delete(UserWarehouseCredentialsTableName)
                .simulateError(error);

            await expect(
                model.updateUser(userDetails.user_uuid, undefined, {
                    isActive: false,
                }),
            ).rejects.toBe(error);

            expect(tracker.history.transactions).toHaveLength(1);
            expect(tracker.history.transactions[0].state).toBe('rolled back');
            expect(
                tracker.history.transactions[0].queries.map(
                    ({ method }) => method,
                ),
            ).toEqual(['update', 'delete']);
            expect(model.getUserDetailsByUuid).not.toHaveBeenCalled();
        });
    });

    describe('getSessionUserFromCacheOrDB', () => {
        const userUuid = 'user-1';
        const organizationUuid = 'org-1';
        let savedExperimentalCache: string | undefined;

        beforeEach(() => {
            savedExperimentalCache = process.env.EXPERIMENTAL_CACHE;
            process.env.EXPERIMENTAL_CACHE = 'true';
        });

        afterEach(() => {
            if (savedExperimentalCache === undefined) {
                delete process.env.EXPERIMENTAL_CACHE;
            } else {
                process.env.EXPERIMENTAL_CACHE = savedExperimentalCache;
            }
            vi.doUnmock('node-cache');
            vi.resetModules();
        });

        it('serves a cached setup-complete user', async () => {
            const { CachedUserModel } =
                await loadUserModelWithSessionUserCache();
            const model = new CachedUserModel({
                database: vi.fn() as unknown as Knex,
                lightdashConfig,
                featureFlagModel,
            });
            const sessionUser = {
                userUuid,
                organizationUuid,
                isSetupComplete: true,
                isEmailVerified: true,
            } as SessionUser;
            const findSessionUser = vi
                .spyOn(model, 'findSessionUserAndOrgByUuid')
                .mockResolvedValue(sessionUser);

            await model.getSessionUserFromCacheOrDB(userUuid, organizationUuid);
            const result = await model.getSessionUserFromCacheOrDB(
                userUuid,
                organizationUuid,
            );

            expect(result).toEqual({ sessionUser, cacheHit: true });
            expect(findSessionUser).toHaveBeenCalledOnce();
        });

        it('treats a cached incomplete user as a cache miss', async () => {
            const { CachedUserModel, entries } =
                await loadUserModelWithSessionUserCache();
            const model = new CachedUserModel({
                database: vi.fn() as unknown as Knex,
                lightdashConfig,
                featureFlagModel,
            });
            const incompleteUser = {
                userUuid,
                organizationUuid,
                isSetupComplete: false,
                isEmailVerified: true,
            } as SessionUser;
            const sessionUser = {
                ...incompleteUser,
                isSetupComplete: true,
            };
            entries.set(`${userUuid}::${organizationUuid}`, incompleteUser);
            const findSessionUser = vi
                .spyOn(model, 'findSessionUserAndOrgByUuid')
                .mockResolvedValue(sessionUser);

            const result = await model.getSessionUserFromCacheOrDB(
                userUuid,
                organizationUuid,
            );

            expect(result).toEqual({ sessionUser, cacheHit: false });
            expect(findSessionUser).toHaveBeenCalledWith(
                userUuid,
                organizationUuid,
            );
        });

        it('does not cache an incomplete user', async () => {
            const { CachedUserModel, sessionUserCache } =
                await loadUserModelWithSessionUserCache();
            const model = new CachedUserModel({
                database: vi.fn() as unknown as Knex,
                lightdashConfig,
                featureFlagModel,
            });
            const sessionUser = {
                userUuid,
                organizationUuid,
                isSetupComplete: false,
                isEmailVerified: true,
            } as SessionUser;
            const findSessionUser = vi
                .spyOn(model, 'findSessionUserAndOrgByUuid')
                .mockResolvedValue(sessionUser);

            await model.getSessionUserFromCacheOrDB(userUuid, organizationUuid);
            await model.getSessionUserFromCacheOrDB(userUuid, organizationUuid);

            expect(findSessionUser).toHaveBeenCalledTimes(2);
            expect(sessionUserCache.set).not.toHaveBeenCalled();
        });

        it('does not cache an unverified user', async () => {
            const { CachedUserModel, sessionUserCache } =
                await loadUserModelWithSessionUserCache();
            const model = new CachedUserModel({
                database: vi.fn() as unknown as Knex,
                lightdashConfig,
                featureFlagModel,
            });
            const sessionUser = {
                userUuid,
                organizationUuid,
                isSetupComplete: true,
                isEmailVerified: false,
            } as SessionUser;
            const findSessionUser = vi
                .spyOn(model, 'findSessionUserAndOrgByUuid')
                .mockResolvedValue(sessionUser);

            await model.getSessionUserFromCacheOrDB(userUuid, organizationUuid);
            await model.getSessionUserFromCacheOrDB(userUuid, organizationUuid);

            expect(findSessionUser).toHaveBeenCalledTimes(2);
            expect(sessionUserCache.set).not.toHaveBeenCalled();
        });
    });

    describe('findSessionUserByPersonalAccessToken', () => {
        const rotationConfig = {
            ...lightdashConfig,
            lightdashSecrets: {
                active: 'new secret',
                fallbacks: ['old secret', 'older secret'],
                all: ['new secret', 'old secret', 'older secret'],
            },
        } as unknown as LightdashConfig;

        const patRow = (tokenHash: string, uuid: string = 'pat-uuid') => ({
            ...userDetails,
            personal_access_token_uuid: uuid,
            token_hash: tokenHash,
            created_at: new Date('2024-01-01'),
            rotated_at: null,
            last_used_at: null,
            description: 'test token',
            expires_at: null,
            created_by_user_id: userDetails.user_id,
        });

        const mockDatabase = knex({ client: MockClient, dialect: 'pg' });
        let tracker: Tracker;

        const createPatUserModel = () => {
            const model = new UserModel({
                database: mockDatabase as unknown as Knex,
                lightdashConfig: rotationConfig,
                featureFlagModel,
            });
            (
                model as unknown as {
                    generateUserAbilityBuilder: () => Promise<unknown>;
                }
            ).generateUserAbilityBuilder = vi.fn(async () => ({
                abilityBuilder: { rules: [], build: () => ({}) },
                lightdashUser: { userUuid: userDetails.user_uuid },
            }));
            return model;
        };

        beforeAll(() => {
            tracker = getTracker();
        });

        afterEach(() => {
            tracker.reset();
            vi.clearAllMocks();
        });

        it('performs one bcrypt hash and one grouped query for an active match', async () => {
            tracker.on
                .select('users')
                .responseOnce([patRow('bcrypt:new secret:token')]);

            const result =
                await createPatUserModel().findSessionUserByPersonalAccessToken(
                    'token',
                );

            expect(result?.cacheHit).toBe(false);
            expect(hashWithSecret).toHaveBeenCalledTimes(1);
            expect(hashWithSecret).toHaveBeenCalledWith('token', 'new secret');
            expect(tracker.history.select).toHaveLength(1);
            expect(tracker.history.select[0].bindings).toEqual(
                expect.arrayContaining([
                    'bcrypt:new secret:token',
                    'sha256:token',
                ]),
            );
        });

        it('matches a legacy sha256 hash without extra bcrypt work', async () => {
            tracker.on.select('users').responseOnce([patRow('sha256:token')]);
            tracker.on.update('personal_access_tokens').responseOnce(1);

            const result =
                await createPatUserModel().findSessionUserByPersonalAccessToken(
                    'token',
                );

            expect(hashWithSecret).toHaveBeenCalledTimes(1);
            expect(result?.data.personalAccessToken.uuid).toEqual('pat-uuid');
        });

        it('derives fallback hashes only after a miss and matches them in one grouped query', async () => {
            tracker.on.select('users').responseOnce([]);
            tracker.on
                .select('users')
                .responseOnce([patRow('bcrypt:old secret:token')]);
            tracker.on.update('personal_access_tokens').responseOnce(1);

            const result =
                await createPatUserModel().findSessionUserByPersonalAccessToken(
                    'token',
                );

            expect(vi.mocked(hashWithSecret).mock.calls).toEqual([
                ['token', 'new secret'],
                ['token', 'old secret'],
                ['token', 'older secret'],
            ]);
            expect(tracker.history.select).toHaveLength(2);
            expect(tracker.history.select[1].bindings).toEqual(
                expect.arrayContaining([
                    'bcrypt:old secret:token',
                    'bcrypt:older secret:token',
                ]),
            );
            expect(result?.data.personalAccessToken.uuid).toEqual('pat-uuid');
        });

        it('prefers the earliest configured fallback when several rows match', async () => {
            tracker.on.select('users').responseOnce([]);
            tracker.on
                .select('users')
                .responseOnce([
                    patRow('bcrypt:older secret:token', 'older-pat-uuid'),
                    patRow('bcrypt:old secret:token', 'old-pat-uuid'),
                ]);
            tracker.on.update('personal_access_tokens').responseOnce(1);

            const result =
                await createPatUserModel().findSessionUserByPersonalAccessToken(
                    'token',
                );

            expect(result?.data.personalAccessToken.uuid).toEqual(
                'old-pat-uuid',
            );
        });

        it('misses with a single grouped fallback query before returning undefined', async () => {
            tracker.on.select('users').response([]);

            const result =
                await createPatUserModel().findSessionUserByPersonalAccessToken(
                    'token',
                );

            expect(result).toBeUndefined();
            expect(vi.mocked(hashWithSecret).mock.calls).toEqual([
                ['token', 'new secret'],
                ['token', 'old secret'],
                ['token', 'older secret'],
            ]);
            expect(tracker.history.select).toHaveLength(2);
        });

        it('re-keys a fallback match to the active hash with a compare-and-swap', async () => {
            tracker.on.select('users').responseOnce([]);
            tracker.on
                .select('users')
                .responseOnce([patRow('bcrypt:old secret:token')]);
            tracker.on.update('personal_access_tokens').responseOnce(1);

            const result =
                await createPatUserModel().findSessionUserByPersonalAccessToken(
                    'token',
                );

            expect(result?.data.personalAccessToken.uuid).toEqual('pat-uuid');
            expect(tracker.history.update).toHaveLength(1);
            expect(tracker.history.update[0].sql).toContain(
                '"personal_access_token_uuid" = $2',
            );
            expect(tracker.history.update[0].bindings).toEqual([
                'bcrypt:new secret:token',
                'pat-uuid',
                'bcrypt:old secret:token',
            ]);
        });

        it('does not rewrite an active-hash match', async () => {
            tracker.on
                .select('users')
                .responseOnce([patRow('bcrypt:new secret:token')]);

            await createPatUserModel().findSessionUserByPersonalAccessToken(
                'token',
            );

            expect(tracker.history.update).toHaveLength(0);
        });

        it('authenticates when the re-key fails', async () => {
            tracker.on.select('users').responseOnce([patRow('sha256:token')]);
            tracker.on
                .update('personal_access_tokens')
                .simulateErrorOnce('connection lost');

            const result =
                await createPatUserModel().findSessionUserByPersonalAccessToken(
                    'token',
                );

            expect(result?.data.personalAccessToken.uuid).toEqual('pat-uuid');
        });
    });
});
