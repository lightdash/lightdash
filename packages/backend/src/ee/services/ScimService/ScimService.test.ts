import {
    ForbiddenError,
    GroupWithMembers,
    LightdashUser,
    NotFoundError,
    OrganizationMemberRole,
    ParameterError,
    ProjectType,
    ScimError,
    ScimSchemaType,
    ScimUpsertGroup,
    ScimUserRole,
} from '@lightdash/common';
import { ScimPatch } from 'scim-patch';
import * as winston from '../../../logging/winston';
import { GroupsModel } from '../../../models/GroupsModel';
import { ScimService } from './ScimService';
import {
    mockOrganizationCustomRole,
    mockScimAccount,
    mockUser,
    ScimServiceArgumentsMock,
} from './ScimService.mock';

describe('ScimService', () => {
    const service = new ScimService(ScimServiceArgumentsMock);
    const organizationCustomScimRole: ScimUserRole = {
        value: mockOrganizationCustomRole.roleUuid,
        display: mockOrganizationCustomRole.name,
        type: 'Organization',
        primary: true,
    };
    const organizationCustomRoleUser: LightdashUser = {
        ...mockUser,
        userId: 1,
        roleUuid: mockOrganizationCustomRole.roleUuid,
        isTrackingAnonymized: false,
        isMarketingOptedIn: false,
        isSetupComplete: true,
        createdAt: mockUser.userCreatedAt,
        updatedAt: mockUser.userUpdatedAt,
        timezone: null,
    };

    beforeEach(() => {
        vi.clearAllMocks();
    });

    describe('audit events for account changes', () => {
        const auditLogSpy = vi
            .spyOn(winston, 'logAuditEvent')
            .mockImplementation(() => {});
        const eventsFor = (action: string) =>
            auditLogSpy.mock.calls
                .map(([event]) => event)
                .filter((event) => event.action === action);
        const account = Object.assign(
            Object.create(Object.getPrototypeOf(mockScimAccount)),
            mockScimAccount,
            { requestContext: { ip: '203.0.113.7' } },
        );

        test('records the user a SCIM client creates', async () => {
            await service.createUser({
                account,
                user: {
                    schemas: [ScimSchemaType.USER],
                    userName: 'New-User@example.com',
                    active: true,
                },
                organizationUuid: mockUser.organizationUuid,
            });

            expect(eventsFor('user_created')).toEqual([
                expect.objectContaining({
                    actor: expect.objectContaining({ type: 'service-account' }),
                    context: expect.objectContaining({ ip: '203.0.113.7' }),
                    resource: expect.objectContaining({
                        metadata: {
                            email: 'new-user@example.com',
                            basis: 'scim',
                            userUuid: mockUser.userUuid,
                        },
                    }),
                }),
            ]);
        });

        test.each([
            { userName: 'renamed@example.com', changes: 1 },
            { userName: mockUser.email.toUpperCase(), changes: 0 },
        ])(
            'records $changes email change(s) when SCIM sends $userName',
            async ({ userName, changes }) => {
                await service.updateUser({
                    account,
                    user: { schemas: [ScimSchemaType.USER], userName },
                    userUuid: mockUser.userUuid,
                    organizationUuid: mockUser.organizationUuid,
                });

                const events = eventsFor('email_change');
                expect(events).toHaveLength(changes);
                events.forEach((event) =>
                    expect(event.resource.metadata).toEqual({
                        email: 'renamed@example.com',
                        previousEmail: mockUser.email.toLowerCase(),
                        userUuid: mockUser.userUuid,
                    }),
                );
            },
        );
    });

    describe('convertLightdashUserToScimUser', () => {
        test('should correctly add role to extension schema', () => {
            // Access the private method using type assertion
            const convertMethod =
                // @ts-expect-error - accessing private method for testing
                service.convertLightdashUserToScimUser.bind(service);

            // Create a test user with a role
            const testUser: LightdashUser = {
                userUuid: 'test-uuid',
                firstName: 'Test',
                lastName: 'User',
                email: 'test@example.com',
                isActive: true,
                role: OrganizationMemberRole.ADMIN,
                createdAt: new Date(),
                updatedAt: new Date(),
                organizationUuid: 'org-uuid',
                userId: 0,
                isTrackingAnonymized: false,
                isMarketingOptedIn: false,
                avatarUrl: null,
                avatarGradient: null,
                timezone: null,
                isSetupComplete: false,
            };

            // Convert the user to a SCIM user with mock roles
            const mockRoles = [
                {
                    value: OrganizationMemberRole.ADMIN,
                    display: OrganizationMemberRole.ADMIN,
                    type: 'Organization',
                    primary: true,
                },
            ];
            const scimUser = convertMethod(testUser, mockRoles);

            // Verify the entire SCIM user object
            expect(scimUser).toEqual({
                schemas: [
                    ScimSchemaType.USER,
                    ScimSchemaType.LIGHTDASH_USER_EXTENSION,
                ],
                id: testUser.userUuid,
                userName: testUser.email,
                name: {
                    givenName: testUser.firstName,
                    familyName: testUser.lastName,
                },
                active: testUser.isActive,
                emails: [
                    {
                        value: testUser.email,
                        primary: true,
                    },
                ],
                roles: [
                    {
                        value: OrganizationMemberRole.ADMIN,
                        display: OrganizationMemberRole.ADMIN,
                        type: 'Organization',
                        primary: true,
                    },
                ],
                [ScimSchemaType.LIGHTDASH_USER_EXTENSION]: {
                    role: OrganizationMemberRole.ADMIN,
                },
                meta: {
                    resourceType: 'User',
                    created: testUser.createdAt,
                    lastModified: testUser.updatedAt,
                    location: expect.stringContaining(
                        `/api/v1/scim/v2/Users/${testUser.userUuid}`,
                    ),
                },
            });
        });

        test('should not add extension schema if user has no role', () => {
            // Access the private method using type assertion
            const convertMethod =
                // @ts-expect-error - accessing private method for testing
                service.convertLightdashUserToScimUser.bind(service);

            // Create a test user without a role
            const testUser: LightdashUser = {
                userUuid: 'test-uuid',
                firstName: 'Test',
                lastName: 'User',
                email: 'test@example.com',
                isActive: true,
                createdAt: new Date(),
                updatedAt: new Date(),
                organizationUuid: 'org-uuid',
                userId: 0,
                isTrackingAnonymized: false,
                isMarketingOptedIn: false,
                avatarUrl: null,
                avatarGradient: null,
                timezone: null,
                isSetupComplete: false,
            };

            // Convert the user to a SCIM user with no roles
            const mockRoles: ScimUserRole[] = [];
            const scimUser = convertMethod(testUser, mockRoles);

            // Verify the entire SCIM user object
            expect(scimUser).toEqual({
                schemas: [ScimSchemaType.USER],
                id: testUser.userUuid,
                userName: testUser.email,
                name: {
                    givenName: testUser.firstName,
                    familyName: testUser.lastName,
                },
                active: testUser.isActive,
                emails: [
                    {
                        value: testUser.email,
                        primary: true,
                    },
                ],
                roles: [],
                meta: {
                    resourceType: 'User',
                    created: testUser.createdAt,
                    lastModified: testUser.updatedAt,
                    location: expect.stringContaining(
                        `/api/v1/scim/v2/Users/${testUser.userUuid}`,
                    ),
                },
            });

            // Additional verification that the extension schema is not present
            expect(scimUser.schemas).not.toContain(
                ScimSchemaType.LIGHTDASH_USER_EXTENSION,
            );
            expect(
                scimUser[ScimSchemaType.LIGHTDASH_USER_EXTENSION],
            ).toBeUndefined();
        });
    });

    describe('getScimUserEmail', () => {
        test('should return email when username is a valid email', () => {
            const validEmail = mockUser.email;
            const result = ScimService.getScimUserEmail({
                userName: validEmail,
            });
            expect(result).toBe(validEmail);
        });

        test('should throw error when username is not a valid email', () => {
            expect(() => {
                ScimService.getScimUserEmail({ userName: 'not-an-email' });
            }).toThrow('Username must be a valid email');

            expect(() => {
                ScimService.getScimUserEmail({ userName: '' });
            }).toThrow('Username must be a valid email');

            expect(() => {
                // @ts-ignore
                ScimService.getScimUserEmail({ userName: undefined });
            }).toThrow('Username must be a valid email');
        });
    });

    describe('getUser', () => {
        test('should return an organization-level custom role', async () => {
            const { organizationMemberProfileModel } = ScimServiceArgumentsMock;
            vi.mocked(
                organizationMemberProfileModel.getOrganizationMemberByUuid,
            ).mockResolvedValueOnce({
                ...mockUser,
                roleUuid: mockOrganizationCustomRole.roleUuid,
            });

            const result = await service.getUser({
                account: mockScimAccount,
                userUuid: mockUser.userUuid,
                organizationUuid: mockUser.organizationUuid,
            });

            expect(result.roles).toContainEqual(organizationCustomScimRole);
        });
    });

    describe('createUser', () => {
        test('should ensure default user spaces after assigning roles', async () => {
            const { rolesModel, userService } = ScimServiceArgumentsMock;

            await service.createUser({
                account: mockScimAccount,
                user: {
                    schemas: [ScimSchemaType.USER],
                    userName: 'new-user@example.com',
                    active: true,
                    roles: [
                        {
                            value: OrganizationMemberRole.MEMBER,
                            type: 'Organization',
                            primary: true,
                        },
                    ],
                },
                organizationUuid: mockUser.organizationUuid,
            });

            expect(
                userService.ensureDefaultUserSpacesForUser,
            ).toHaveBeenCalledExactlyOnceWith({
                userUuid: mockUser.userUuid,
                organizationUuid: mockUser.organizationUuid,
            });
            expect(
                vi.mocked(rolesModel.setUserOrgAndProjectRoles).mock
                    .invocationCallOrder[0],
            ).toBeLessThan(
                vi.mocked(userService.ensureDefaultUserSpacesForUser).mock
                    .invocationCallOrder[0],
            );
        });

        test('should not ensure default user spaces for an inactive user', async () => {
            const { userService } = ScimServiceArgumentsMock;

            await service.createUser({
                account: mockScimAccount,
                user: {
                    schemas: [ScimSchemaType.USER],
                    userName: 'new-user@example.com',
                    active: false,
                },
                organizationUuid: mockUser.organizationUuid,
            });

            expect(
                userService.ensureDefaultUserSpacesForUser,
            ).not.toHaveBeenCalled();
        });

        test('should succeed when ensuring default user spaces fails', async () => {
            const { userService } = ScimServiceArgumentsMock;
            vi.mocked(
                userService.ensureDefaultUserSpacesForUser,
            ).mockRejectedValueOnce(new Error('Failed to create space'));

            await expect(
                service.createUser({
                    account: mockScimAccount,
                    user: {
                        schemas: [ScimSchemaType.USER],
                        userName: 'new-user@example.com',
                        active: true,
                    },
                    organizationUuid: mockUser.organizationUuid,
                }),
            ).resolves.toMatchObject({ id: mockUser.userUuid });
        });

        test('should create user with default role when no role is provided', async () => {
            // Create a SCIM user without a role in the extension schema
            const scimUser = {
                schemas: [ScimSchemaType.USER],
                userName: 'new-user@example.com',
                name: {
                    givenName: 'New',
                    familyName: 'User',
                },
                active: true,
                emails: [
                    {
                        value: 'new-user@example.com',
                        primary: true,
                    },
                ],
            };

            // Call createUser
            await service.createUser({
                account: mockScimAccount,
                user: scimUser,
                organizationUuid: 'org-uuid',
            });

            // Verify that createOrganizationMembershipByUuid was called with the default role
            const { organizationMemberProfileModel } = ScimServiceArgumentsMock;
            expect(
                organizationMemberProfileModel.createOrganizationMembershipByUuid,
            ).toHaveBeenCalledWith({
                organizationUuid: 'org-uuid',
                userUuid: mockUser.userUuid,
                role: OrganizationMemberRole.MEMBER, // Default role
            });
        });

        test('should create user with provided role when valid role is in extension schema', async () => {
            // Create a SCIM user with a valid role in the extension schema
            const scimUser = {
                schemas: [
                    ScimSchemaType.USER,
                    ScimSchemaType.LIGHTDASH_USER_EXTENSION,
                ],
                userName: 'new-user@example.com',
                name: {
                    givenName: 'New',
                    familyName: 'User',
                },
                active: true,
                emails: [
                    {
                        value: 'new-user@example.com',
                        primary: true,
                    },
                ],
                [ScimSchemaType.LIGHTDASH_USER_EXTENSION]: {
                    role: OrganizationMemberRole.ADMIN, // Valid role
                },
            };

            // Call createUser
            await service.createUser({
                account: mockScimAccount,
                user: scimUser,
                organizationUuid: 'org-uuid',
            });

            // Verify that createOrganizationMembershipByUuid was called with the provided role
            const { organizationMemberProfileModel } = ScimServiceArgumentsMock;
            expect(
                organizationMemberProfileModel.createOrganizationMembershipByUuid,
            ).toHaveBeenCalledWith({
                organizationUuid: 'org-uuid',
                userUuid: mockUser.userUuid,
                role: OrganizationMemberRole.ADMIN, // Provided role
            });
        });

        test('should create user with an organization-level custom role', async () => {
            const { rolesModel, userModel } = ScimServiceArgumentsMock;
            vi.mocked(userModel.getUserDetailsByUuid).mockResolvedValueOnce(
                organizationCustomRoleUser,
            );

            const result = await service.createUser({
                account: mockScimAccount,
                user: {
                    schemas: [ScimSchemaType.USER],
                    userName: 'new-user@example.com',
                    name: {
                        givenName: 'New',
                        familyName: 'User',
                    },
                    active: true,
                    emails: [
                        {
                            value: 'new-user@example.com',
                            primary: true,
                        },
                    ],
                    roles: [organizationCustomScimRole],
                },
                organizationUuid: 'org-uuid',
            });

            expect(rolesModel.setUserOrgAndProjectRoles).toHaveBeenCalledWith(
                'org-uuid',
                mockUser.userUuid,
                mockOrganizationCustomRole.roleUuid,
                [],
                true,
            );
            expect(result.roles).toContainEqual(organizationCustomScimRole);
        });

        test('should reject a bare no-role value before creating a user', async () => {
            const { organizationMemberProfileModel, userModel } =
                ScimServiceArgumentsMock;

            await expect(
                service.createUser({
                    account: mockScimAccount,
                    user: {
                        schemas: [ScimSchemaType.USER],
                        userName: 'new-user@example.com',
                        name: {
                            givenName: 'New',
                            familyName: 'User',
                        },
                        active: true,
                        emails: [
                            {
                                value: 'new-user@example.com',
                                primary: true,
                            },
                        ],
                        roles: [
                            {
                                value: 'no-role',
                                type: 'Organization',
                                primary: true,
                            },
                        ],
                    },
                    organizationUuid: 'org-uuid',
                }),
            ).rejects.toMatchObject({
                detail: 'Invalid role values: no-role',
                status: '400',
                scimType: 'invalidValue',
            });

            expect(userModel.createUser).not.toHaveBeenCalled();
            expect(
                organizationMemberProfileModel.createOrganizationMembershipByUuid,
            ).not.toHaveBeenCalled();
        });

        test('should adopt orphan user (verified email but no organization) instead of creating', async () => {
            const orphanUser = {
                ...mockUser,
                userUuid: 'orphan-uuid',
                email: 'orphan@example.com',
                organizationUuid: undefined, // orphan: no org membership
            } as unknown as LightdashUser;
            const {
                userModel,
                organizationMemberProfileModel,
                openIdIdentityModel,
            } = ScimServiceArgumentsMock;
            (
                userModel.findUserByEmail as import('vitest').Mock
            ).mockResolvedValueOnce(orphanUser);

            const scimUser = {
                schemas: [ScimSchemaType.USER],
                userName: 'orphan@example.com',
                name: { givenName: 'Orphan', familyName: 'User' },
                active: true,
                emails: [{ value: 'orphan@example.com', primary: true }],
            };

            await service.createUser({
                account: mockScimAccount,
                user: scimUser,
                organizationUuid: 'org-uuid',
            });

            // Adoption: existing user joined to org, no new user created,
            // openid_identity rows are NOT wiped.
            expect(userModel.createUser).not.toHaveBeenCalled();
            expect(
                openIdIdentityModel.deleteIdentitiesByEmail,
            ).not.toHaveBeenCalled();
            expect(
                organizationMemberProfileModel.createOrganizationMembershipByUuid,
            ).toHaveBeenCalledWith({
                organizationUuid: 'org-uuid',
                userUuid: 'orphan-uuid',
                role: OrganizationMemberRole.MEMBER,
            });
        });

        test('should replace, not adopt, an orphan user with an unverified email', async () => {
            const { userModel, organizationMemberProfileModel } =
                ScimServiceArgumentsMock;
            vi.mocked(userModel.findUserByEmail).mockResolvedValueOnce({
                ...mockUser,
                userUuid: 'pre-registered-uuid',
                email: 'orphan@example.com',
                organizationUuid: undefined,
            } as unknown as LightdashUser);
            vi.mocked(userModel.deleteUnclaimedUser).mockResolvedValueOnce(
                true,
            );

            await service.createUser({
                account: mockScimAccount,
                user: {
                    schemas: [ScimSchemaType.USER],
                    userName: 'orphan@example.com',
                    name: { givenName: 'Orphan', familyName: 'User' },
                    active: true,
                    emails: [{ value: 'orphan@example.com', primary: true }],
                },
                organizationUuid: 'org-uuid',
            });

            expect(userModel.deleteUnclaimedUser).toHaveBeenCalledWith(
                'pre-registered-uuid',
            );
            expect(userModel.createUser).toHaveBeenCalledOnce();
            expect(
                organizationMemberProfileModel.createOrganizationMembershipByUuid,
            ).toHaveBeenCalledWith({
                organizationUuid: 'org-uuid',
                userUuid: mockUser.userUuid,
                role: OrganizationMemberRole.MEMBER,
            });
        });

        test('should throw 409 (and NOT wipe openid) when user already belongs to an organization', async () => {
            const userWithOrg = {
                ...mockUser,
                email: 'existing@example.com',
                organizationUuid: 'some-org-uuid',
            } as unknown as LightdashUser;
            const { userModel, openIdIdentityModel } = ScimServiceArgumentsMock;
            (
                userModel.findUserByEmail as import('vitest').Mock
            ).mockResolvedValueOnce(userWithOrg);

            const scimUser = {
                schemas: [ScimSchemaType.USER],
                userName: 'existing@example.com',
                name: { givenName: 'Existing', familyName: 'User' },
                active: true,
                emails: [{ value: 'existing@example.com', primary: true }],
            };

            await expect(
                service.createUser({
                    account: mockScimAccount,
                    user: scimUser,
                    organizationUuid: 'org-uuid',
                }),
            ).rejects.toThrow(/already in use/);

            // The bug: previously, openid was deleted before the throw.
            // After the fix, no deletion occurs.
            expect(
                openIdIdentityModel.deleteIdentitiesByEmail,
            ).not.toHaveBeenCalled();
            expect(userModel.createUser).not.toHaveBeenCalled();
        });

        test('should throw error when invalid role is provided in extension schema', async () => {
            // Create a SCIM user with an invalid role in the extension schema
            const scimUser = {
                schemas: [
                    ScimSchemaType.USER,
                    ScimSchemaType.LIGHTDASH_USER_EXTENSION,
                ],
                userName: 'new-user@example.com',
                name: {
                    givenName: 'New',
                    familyName: 'User',
                },
                active: true,
                emails: [
                    {
                        value: 'new-user@example.com',
                        primary: true,
                    },
                ],
                [ScimSchemaType.LIGHTDASH_USER_EXTENSION]: {
                    role: 'invalid_role', // Invalid role
                },
            };

            // Call createUser with the invalid role and expect it to throw an error
            await expect(
                service.createUser({
                    account: mockScimAccount,
                    user: scimUser,
                    organizationUuid: 'org-uuid',
                }),
            ).rejects.toThrow(/Invalid role/);
        });
    });

    describe('updateUser', () => {
        test.each([
            ['active', true],
            ['active status omitted', undefined],
        ])(
            'should ensure default user spaces after assigning roles when %s',
            async (_case, active) => {
                const { rolesModel, userService } = ScimServiceArgumentsMock;

                await service.updateUser({
                    account: mockScimAccount,
                    user: {
                        schemas: [ScimSchemaType.USER],
                        userName: mockUser.email,
                        ...(active === undefined ? {} : { active }),
                        roles: [
                            {
                                value: OrganizationMemberRole.MEMBER,
                                type: 'Organization',
                                primary: true,
                            },
                        ],
                    },
                    userUuid: mockUser.userUuid,
                    organizationUuid: mockUser.organizationUuid,
                });

                expect(
                    userService.ensureDefaultUserSpacesForUser,
                ).toHaveBeenCalledExactlyOnceWith({
                    userUuid: mockUser.userUuid,
                    organizationUuid: mockUser.organizationUuid,
                });
                expect(
                    vi.mocked(rolesModel.setUserOrgAndProjectRoles).mock
                        .invocationCallOrder[0],
                ).toBeLessThan(
                    vi.mocked(userService.ensureDefaultUserSpacesForUser).mock
                        .invocationCallOrder[0],
                );
            },
        );

        test('should not ensure default user spaces for a deactivated user', async () => {
            const { userService } = ScimServiceArgumentsMock;

            await service.updateUser({
                account: mockScimAccount,
                user: {
                    schemas: [ScimSchemaType.USER],
                    userName: mockUser.email,
                    active: false,
                },
                userUuid: mockUser.userUuid,
                organizationUuid: mockUser.organizationUuid,
            });

            expect(
                userService.ensureDefaultUserSpacesForUser,
            ).not.toHaveBeenCalled();
        });

        test('should downgrade role to MEMBER and remove project and group memberships when deactivating user', async () => {
            const { organizationMemberProfileModel, rolesModel, groupsModel } =
                ScimServiceArgumentsMock;

            // Force current org role to ADMIN so downgrade path is executed
            vi.spyOn(
                organizationMemberProfileModel,
                'getOrganizationMemberByUuid',
            ).mockResolvedValueOnce({
                ...mockUser,
                role: OrganizationMemberRole.ADMIN,
            });

            // Deactivation payload
            const scimUser = {
                schemas: [ScimSchemaType.USER],
                userName: mockUser.email,
                name: {
                    givenName: mockUser.firstName,
                    familyName: mockUser.lastName,
                },
                active: false,
                emails: [
                    {
                        value: mockUser.email,
                        primary: true,
                    },
                ],
            };

            await service.updateUser({
                account: mockScimAccount,
                user: scimUser,
                userUuid: mockUser.userUuid,
                organizationUuid: mockUser.organizationUuid,
            });

            expect(rolesModel.setUserOrgAndProjectRoles).toHaveBeenCalledWith(
                mockUser.organizationUuid,
                mockUser.userUuid,
                OrganizationMemberRole.MEMBER,
                [],
                false,
            );

            // Removed from all groups in org
            expect(groupsModel.removeUserFromAllGroups).toHaveBeenCalledWith({
                organizationUuid: mockUser.organizationUuid,
                userUuid: mockUser.userUuid,
            });
        });

        test('should clear a custom organization role when deactivating user', async () => {
            const { organizationMemberProfileModel, rolesModel } =
                ScimServiceArgumentsMock;
            vi.mocked(
                organizationMemberProfileModel.getOrganizationMemberByUuid,
            ).mockResolvedValueOnce({
                ...mockUser,
                roleUuid: mockOrganizationCustomRole.roleUuid,
            });

            await service.updateUser({
                account: mockScimAccount,
                user: {
                    schemas: [ScimSchemaType.USER],
                    userName: mockUser.email,
                    name: {
                        givenName: mockUser.firstName,
                        familyName: mockUser.lastName,
                    },
                    active: false,
                    emails: [
                        {
                            value: mockUser.email,
                            primary: true,
                        },
                    ],
                    roles: [organizationCustomScimRole],
                },
                userUuid: mockUser.userUuid,
                organizationUuid: mockUser.organizationUuid,
            });

            expect(rolesModel.setUserOrgAndProjectRoles).toHaveBeenCalledTimes(
                1,
            );
            expect(rolesModel.setUserOrgAndProjectRoles).toHaveBeenCalledWith(
                mockUser.organizationUuid,
                mockUser.userUuid,
                OrganizationMemberRole.MEMBER,
                [],
                false,
            );
        });

        test('should throw error when an invalid role is provided', async () => {
            // Create a SCIM user with an invalid role in the extension schema
            const scimUser = {
                schemas: [
                    ScimSchemaType.USER,
                    ScimSchemaType.LIGHTDASH_USER_EXTENSION,
                ],
                userName: mockUser.email,
                name: {
                    givenName: mockUser.firstName,
                    familyName: mockUser.lastName,
                },
                active: mockUser.isActive,
                emails: [
                    {
                        value: mockUser.email,
                        primary: true,
                    },
                ],
                [ScimSchemaType.LIGHTDASH_USER_EXTENSION]: {
                    role: 'invalid_role', // This is not a valid OrganizationMemberRole
                },
            };

            // Call updateUser with the invalid role and expect it to throw an error
            await expect(
                service.updateUser({
                    account: mockScimAccount,
                    user: scimUser,
                    userUuid: mockUser.userUuid,
                    organizationUuid: mockUser.organizationUuid,
                }),
            ).rejects.toThrow(/Invalid role/);
        });

        test('should update user role when a valid role is provided', async () => {
            // Create a SCIM user with a valid role in the extension schema
            const scimUser = {
                schemas: [
                    ScimSchemaType.USER,
                    ScimSchemaType.LIGHTDASH_USER_EXTENSION,
                ],
                userName: mockUser.email,
                name: {
                    givenName: mockUser.firstName,
                    familyName: mockUser.lastName,
                },
                active: mockUser.isActive,
                emails: [
                    {
                        value: mockUser.email,
                        primary: true,
                    },
                ],
                [ScimSchemaType.LIGHTDASH_USER_EXTENSION]: {
                    role: OrganizationMemberRole.ADMIN, // This is a valid OrganizationMemberRole
                },
            };

            // Reset mocks to ensure clean state
            vi.clearAllMocks();

            // Call updateUser with the valid role
            await service.updateUser({
                account: mockScimAccount,
                user: scimUser,
                userUuid: mockUser.userUuid,
                organizationUuid: mockUser.organizationUuid,
            });

            // Verify that updateOrganizationMember was called with the correct role
            const { organizationMemberProfileModel } = ScimServiceArgumentsMock;
            expect(
                organizationMemberProfileModel.updateOrganizationMember,
            ).toHaveBeenCalledWith(
                mockUser.organizationUuid,
                mockUser.userUuid,
                {
                    role: OrganizationMemberRole.ADMIN,
                },
            );
        });

        test('should update user project roles when roles array is provided', async () => {
            const { rolesModel } = ScimServiceArgumentsMock;

            // Create a SCIM user with project roles
            const scimUser = {
                schemas: [ScimSchemaType.USER],
                userName: mockUser.email,
                name: {
                    givenName: mockUser.firstName,
                    familyName: mockUser.lastName,
                },
                active: mockUser.isActive,
                emails: [
                    {
                        value: mockUser.email,
                        primary: true,
                    },
                ],
                roles: [
                    {
                        value: 'project-1-uuid:admin', // Project-level system role
                        display: 'Analytics Project - Admin',
                        type: 'Project - Analytics Project',
                        primary: false,
                    },
                    {
                        value: 'project-2-uuid:custom-role-1-uuid', // Project-level custom role
                        display: 'Marketing Project - Custom Role',
                        type: 'Project - Analytics Project',
                        primary: false,
                    },
                    {
                        value: OrganizationMemberRole.EDITOR, // Organization-level role
                        display: 'Editor',
                        type: 'Organization',
                        primary: true,
                    },
                ],
            };

            // Reset mocks to ensure clean state
            vi.clearAllMocks();

            // Call updateUser with roles
            await service.updateUser({
                account: mockScimAccount,
                user: scimUser,
                userUuid: mockUser.userUuid,
                organizationUuid: mockUser.organizationUuid,
            });

            expect(rolesModel.setUserOrgAndProjectRoles).toHaveBeenCalledWith(
                mockUser.organizationUuid,
                mockUser.userUuid,
                OrganizationMemberRole.EDITOR,
                [
                    { projectUuid: 'project-1-uuid', roleId: 'admin' },
                    {
                        projectUuid: 'project-2-uuid',
                        roleId: 'custom-role-1-uuid',
                    },
                ],
                true, // excludeProjectPreviews,
            );
        });

        describe('role sets (multiple roles)', () => {
            const baseUser = {
                schemas: [ScimSchemaType.USER],
                userName: mockUser.email,
                name: {
                    givenName: mockUser.firstName,
                    familyName: mockUser.lastName,
                },
                active: true,
                emails: [{ value: mockUser.email, primary: true }],
            };
            const multiRoles = [
                {
                    value: OrganizationMemberRole.EDITOR,
                    display: 'Editor',
                    type: 'Organization',
                    primary: true,
                },
                organizationCustomScimRole,
                {
                    value: 'project-1-uuid:viewer',
                    display: 'Analytics Project - Viewer',
                    type: 'Project - Analytics Project',
                    primary: false,
                },
                {
                    value: 'project-1-uuid:custom-role-1-uuid',
                    display: 'Analytics Project - Data Analyst',
                    type: 'Project - Analytics Project',
                    primary: false,
                },
            ];

            afterEach(() => {
                vi.mocked(
                    ScimServiceArgumentsMock.commercialFeatureFlagModel.get,
                ).mockResolvedValue({ id: 'custom-roles', enabled: false });
            });

            test('rejects multiple roles per level when custom roles are disabled', async () => {
                const { rolesModel } = ScimServiceArgumentsMock;
                await expect(
                    service.updateUser({
                        account: mockScimAccount,
                        user: { ...baseUser, roles: multiRoles },
                        userUuid: mockUser.userUuid,
                        organizationUuid: mockUser.organizationUuid,
                    }),
                ).rejects.toMatchObject({ status: '400' });
                expect(
                    rolesModel.replaceOrganizationUserRoleSet,
                ).not.toHaveBeenCalled();
                expect(
                    rolesModel.setUserOrgAndProjectRoles,
                ).not.toHaveBeenCalled();
            });

            test('replaces organization and project role sets when the flag is on', async () => {
                const { rolesModel, commercialFeatureFlagModel } =
                    ScimServiceArgumentsMock;
                vi.mocked(commercialFeatureFlagModel.get).mockResolvedValue({
                    id: 'custom-roles',
                    enabled: true,
                });

                await service.updateUser({
                    account: mockScimAccount,
                    user: { ...baseUser, roles: multiRoles },
                    userUuid: mockUser.userUuid,
                    organizationUuid: mockUser.organizationUuid,
                });

                expect(
                    rolesModel.setUserOrgAndProjectRoleSets,
                ).toHaveBeenCalledWith(
                    mockUser.organizationUuid,
                    mockUser.userUuid,
                    {
                        systemRole: OrganizationMemberRole.EDITOR,
                        customRoleUuids: [mockOrganizationCustomRole.roleUuid],
                    },
                    [
                        {
                            projectUuid: 'project-1-uuid',
                            roleSet: {
                                systemRole: 'viewer',
                                customRoleUuids: ['custom-role-1-uuid'],
                            },
                        },
                    ],
                    true,
                );
                expect(
                    rolesModel.setUserOrgAndProjectRoles,
                ).not.toHaveBeenCalled();
            });

            test('rejects two system organization roles even when the flag is on', async () => {
                const { commercialFeatureFlagModel } = ScimServiceArgumentsMock;
                vi.mocked(commercialFeatureFlagModel.get).mockResolvedValue({
                    id: 'custom-roles',
                    enabled: true,
                });
                await expect(
                    service.updateUser({
                        account: mockScimAccount,
                        user: {
                            ...baseUser,
                            roles: [
                                {
                                    value: OrganizationMemberRole.EDITOR,
                                    type: 'Organization',
                                    primary: true,
                                },
                                {
                                    value: OrganizationMemberRole.VIEWER,
                                    type: 'Organization',
                                    primary: false,
                                },
                            ],
                        },
                        userUuid: mockUser.userUuid,
                        organizationUuid: mockUser.organizationUuid,
                    }),
                ).rejects.toMatchObject({ status: '400' });
            });

            test('demoting the last admin through SCIM is blocked', async () => {
                const { rolesModel } = ScimServiceArgumentsMock;
                vi.mocked(
                    rolesModel.setUserOrgAndProjectRoles,
                ).mockRejectedValueOnce(
                    new ForbiddenError(
                        'Organization must have at least one admin',
                    ),
                );
                await expect(
                    service.updateUser({
                        account: mockScimAccount,
                        user: {
                            ...baseUser,
                            roles: [
                                {
                                    value: OrganizationMemberRole.VIEWER,
                                    type: 'Organization',
                                    primary: true,
                                },
                            ],
                        },
                        userUuid: mockUser.userUuid,
                        organizationUuid: mockUser.organizationUuid,
                    }),
                ).rejects.toMatchObject({
                    status: '403',
                    detail: 'Organization must have at least one admin',
                });
                expect(
                    rolesModel.setUserOrgAndProjectRoleSets,
                ).not.toHaveBeenCalled();
            });

            test('deactivating the last admin through SCIM is blocked', async () => {
                const { rolesModel, organizationMemberProfileModel } =
                    ScimServiceArgumentsMock;
                vi.mocked(
                    organizationMemberProfileModel.getOrganizationMemberByUuid,
                ).mockResolvedValueOnce({
                    ...mockUser,
                    role: OrganizationMemberRole.ADMIN,
                } as never);
                vi.mocked(
                    rolesModel.setUserOrgAndProjectRoles,
                ).mockRejectedValueOnce(
                    new ForbiddenError(
                        'Organization must have at least one admin',
                    ),
                );
                await expect(
                    service.updateUser({
                        account: mockScimAccount,
                        user: { ...baseUser, active: false },
                        userUuid: mockUser.userUuid,
                        organizationUuid: mockUser.organizationUuid,
                    }),
                ).rejects.toMatchObject({
                    status: '403',
                    detail: 'Organization must have at least one admin',
                });
                // the model guard rejected the deactivation reset; nothing else ran
                expect(
                    rolesModel.setUserOrgAndProjectRoles,
                ).toHaveBeenCalledWith(
                    mockUser.organizationUuid,
                    mockUser.userUuid,
                    OrganizationMemberRole.MEMBER,
                    [],
                    false,
                );
                expect(
                    ScimServiceArgumentsMock.groupsModel
                        .removeUserFromAllGroups,
                ).not.toHaveBeenCalled();
                // guard must fire before user row is touched

                expect(
                    ScimServiceArgumentsMock.userModel.updateUser,
                ).not.toHaveBeenCalled();
            });
        });

        test('should update user with an organization-level custom role', async () => {
            const { rolesModel } = ScimServiceArgumentsMock;

            await service.updateUser({
                account: mockScimAccount,
                user: {
                    schemas: [ScimSchemaType.USER],
                    userName: mockUser.email,
                    name: {
                        givenName: mockUser.firstName,
                        familyName: mockUser.lastName,
                    },
                    active: mockUser.isActive,
                    emails: [
                        {
                            value: mockUser.email,
                            primary: true,
                        },
                    ],
                    roles: [organizationCustomScimRole],
                },
                userUuid: mockUser.userUuid,
                organizationUuid: mockUser.organizationUuid,
            });

            expect(rolesModel.setUserOrgAndProjectRoles).toHaveBeenCalledWith(
                mockUser.organizationUuid,
                mockUser.userUuid,
                mockOrganizationCustomRole.roleUuid,
                [],
                true,
            );
        });

        test('should reject a bare project-level custom role UUID', async () => {
            await expect(
                service.updateUser({
                    account: mockScimAccount,
                    user: {
                        schemas: [ScimSchemaType.USER],
                        userName: mockUser.email,
                        name: {
                            givenName: mockUser.firstName,
                            familyName: mockUser.lastName,
                        },
                        active: mockUser.isActive,
                        emails: [
                            {
                                value: mockUser.email,
                                primary: true,
                            },
                        ],
                        roles: [
                            {
                                value: 'custom-role-1-uuid',
                                type: 'Organization',
                                primary: true,
                            },
                        ],
                    },
                    userUuid: mockUser.userUuid,
                    organizationUuid: mockUser.organizationUuid,
                }),
            ).rejects.toMatchObject({
                detail: 'Invalid role values: custom-role-1-uuid',
                status: '400',
                scimType: 'invalidValue',
            });
        });

        test.each(['no-role', 'invalid-no-role'])(
            'should reject invalid bare organization role value %s before updating the user',
            async (roleValue) => {
                const { rolesModel, userModel } = ScimServiceArgumentsMock;

                await expect(
                    service.updateUser({
                        account: mockScimAccount,
                        user: {
                            schemas: [ScimSchemaType.USER],
                            userName: mockUser.email,
                            name: {
                                givenName: mockUser.firstName,
                                familyName: mockUser.lastName,
                            },
                            active: mockUser.isActive,
                            emails: [
                                {
                                    value: mockUser.email,
                                    primary: true,
                                },
                            ],
                            roles: [
                                {
                                    value: roleValue,
                                    type: 'Organization',
                                    primary: true,
                                },
                            ],
                        },
                        userUuid: mockUser.userUuid,
                        organizationUuid: mockUser.organizationUuid,
                    }),
                ).rejects.toMatchObject({
                    detail: `Invalid role values: ${roleValue}`,
                    status: '400',
                    scimType: 'invalidValue',
                });

                expect(userModel.updateUser).not.toHaveBeenCalled();
                expect(
                    rolesModel.setUserOrgAndProjectRoles,
                ).not.toHaveBeenCalled();
            },
        );

        test.each([
            ['omitted', undefined],
            ['empty', [] as ScimUserRole[]],
        ])(
            'should preserve existing roles when the roles array is %s',
            async (_case, roles) => {
                const {
                    organizationMemberProfileModel,
                    rolesModel,
                    userModel,
                } = ScimServiceArgumentsMock;
                vi.mocked(
                    organizationMemberProfileModel.getOrganizationMemberByUuid,
                ).mockResolvedValueOnce({
                    ...mockUser,
                    roleUuid: mockOrganizationCustomRole.roleUuid,
                });
                vi.mocked(userModel.getUserDetailsByUuid).mockResolvedValueOnce(
                    organizationCustomRoleUser,
                );

                const result = await service.updateUser({
                    account: mockScimAccount,
                    user: {
                        schemas: [ScimSchemaType.USER],
                        userName: mockUser.email,
                        name: {
                            givenName: mockUser.firstName,
                            familyName: mockUser.lastName,
                        },
                        active: mockUser.isActive,
                        emails: [
                            {
                                value: mockUser.email,
                                primary: true,
                            },
                        ],
                        ...(roles === undefined ? {} : { roles }),
                    },
                    userUuid: mockUser.userUuid,
                    organizationUuid: mockUser.organizationUuid,
                });

                expect(
                    rolesModel.setUserOrgAndProjectRoles,
                ).not.toHaveBeenCalled();
                expect(result.roles).toContainEqual(organizationCustomScimRole);
            },
        );

        test('should handle organization-only roles in roles array via unified method', async () => {
            const { organizationMemberProfileModel, rolesModel } =
                ScimServiceArgumentsMock;

            // Create a SCIM user with only organization roles
            const scimUser = {
                schemas: [ScimSchemaType.USER],
                userName: mockUser.email,
                name: {
                    givenName: mockUser.firstName,
                    familyName: mockUser.lastName,
                },
                active: mockUser.isActive,
                emails: [
                    {
                        value: mockUser.email,
                        primary: true,
                    },
                ],
                roles: [
                    {
                        value: OrganizationMemberRole.VIEWER,
                        display: 'Viewer',
                        type: 'Organization',
                        primary: true,
                    },
                ],
            };

            // Reset mocks to ensure clean state
            vi.clearAllMocks();

            // Call updateUser with organization role
            await service.updateUser({
                account: mockScimAccount,
                user: scimUser,
                userUuid: mockUser.userUuid,
                organizationUuid: mockUser.organizationUuid,
            });

            // Verify unified method called with empty project roles
            expect(rolesModel.setUserOrgAndProjectRoles).toHaveBeenCalledWith(
                mockUser.organizationUuid,
                mockUser.userUuid,
                OrganizationMemberRole.VIEWER,
                [],
                true, // excludeProjectPreviews,
            );
        });
    });

    describe('patchUser', () => {
        test('should update user role when a valid role is provided in patch operation with path', async () => {
            // Mock the updateUser method to return a SCIM user
            const updateUserMethod = vi.spyOn(service, 'updateUser');

            // Create a patch operation to update the role with path
            const patchOp: ScimPatch = {
                schemas: [ScimSchemaType.PATCH],
                Operations: [
                    {
                        op: 'Add',
                        path: `${ScimSchemaType.LIGHTDASH_USER_EXTENSION}:role`,
                        value: OrganizationMemberRole.ADMIN,
                    },
                ],
            };

            // Call patchUser with the patch operation
            await service.patchUser({
                account: mockScimAccount,
                userUuid: mockUser.userUuid,
                organizationUuid: mockUser.organizationUuid,
                patchOp,
            });

            // Verify that updateUser was called with correct role
            expect(updateUserMethod).toHaveBeenCalledTimes(1);
            expect(updateUserMethod).toHaveBeenCalledWith(
                expect.objectContaining({
                    user: expect.objectContaining({
                        schemas: [
                            ScimSchemaType.USER,
                            ScimSchemaType.LIGHTDASH_USER_EXTENSION,
                        ],
                        [ScimSchemaType.LIGHTDASH_USER_EXTENSION]: {
                            role: OrganizationMemberRole.ADMIN,
                        },
                    }),
                }),
            );
        });

        test.each([
            'roles[primary eq true].value',
            'roles[primary eq "True"].value',
        ])(
            'should replace the primary organization role using Entra path %s',
            async (path) => {
                const { rolesModel } = ScimServiceArgumentsMock;
                const patchOp: ScimPatch = {
                    schemas: [ScimSchemaType.PATCH],
                    Operations: [
                        {
                            op: 'Add',
                            path,
                            value: OrganizationMemberRole.INTERACTIVE_VIEWER,
                        },
                    ],
                };

                await service.patchUser({
                    account: mockScimAccount,
                    userUuid: mockUser.userUuid,
                    organizationUuid: mockUser.organizationUuid,
                    patchOp,
                });

                expect(
                    rolesModel.setUserOrgAndProjectRoles,
                ).toHaveBeenCalledWith(
                    mockUser.organizationUuid,
                    mockUser.userUuid,
                    OrganizationMemberRole.INTERACTIVE_VIEWER,
                    [],
                    true,
                );
            },
        );

        test.each([
            'roles[value eq "project-1-uuid:admin"]',
            `${ScimSchemaType.USER}:roles[value eq "project-1-uuid:admin"]`,
        ])(
            'should remove a project role using a value filter path %s',
            async (path) => {
                const { rolesModel, userModel } = ScimServiceArgumentsMock;
                vi.mocked(userModel.getUserProjectRoles).mockResolvedValueOnce([
                    {
                        projectUuid: 'project-1-uuid',
                        role: 'admin',
                        roleUuid: undefined,
                    },
                    {
                        projectUuid: 'project-2-uuid',
                        role: 'viewer',
                        roleUuid: undefined,
                    },
                ] as Awaited<ReturnType<typeof userModel.getUserProjectRoles>>);

                await service.patchUser({
                    account: mockScimAccount,
                    userUuid: mockUser.userUuid,
                    organizationUuid: mockUser.organizationUuid,
                    patchOp: {
                        schemas: [ScimSchemaType.PATCH],
                        Operations: [{ op: 'remove', path }],
                    },
                });

                expect(
                    rolesModel.setUserOrgAndProjectRoles,
                ).toHaveBeenCalledWith(
                    mockUser.organizationUuid,
                    mockUser.userUuid,
                    mockUser.role,
                    [{ projectUuid: 'project-2-uuid', roleId: 'viewer' }],
                    true,
                );
            },
        );

        test('should replace the organization role with a custom role', async () => {
            const { rolesModel } = ScimServiceArgumentsMock;

            await service.patchUser({
                account: mockScimAccount,
                userUuid: mockUser.userUuid,
                organizationUuid: mockUser.organizationUuid,
                patchOp: {
                    schemas: [ScimSchemaType.PATCH],
                    Operations: [
                        {
                            op: 'Replace',
                            path: 'roles[primary eq true].value',
                            value: mockOrganizationCustomRole.roleUuid,
                        },
                    ],
                },
            });

            expect(rolesModel.setUserOrgAndProjectRoles).toHaveBeenCalledWith(
                mockUser.organizationUuid,
                mockUser.userUuid,
                mockOrganizationCustomRole.roleUuid,
                [],
                true,
            );
        });

        test('should reject a bare no-role value in a patch', async () => {
            const { rolesModel, userModel } = ScimServiceArgumentsMock;

            await expect(
                service.patchUser({
                    account: mockScimAccount,
                    userUuid: mockUser.userUuid,
                    organizationUuid: mockUser.organizationUuid,
                    patchOp: {
                        schemas: [ScimSchemaType.PATCH],
                        Operations: [
                            {
                                op: 'Replace',
                                path: 'roles[primary eq true].value',
                                value: 'no-role',
                            },
                        ],
                    },
                }),
            ).rejects.toMatchObject({
                detail: 'Invalid role values: no-role',
                status: '400',
                scimType: 'invalidValue',
            });

            expect(userModel.updateUser).not.toHaveBeenCalled();
            expect(rolesModel.setUserOrgAndProjectRoles).not.toHaveBeenCalled();
        });

        test.each([
            ['a forbidden key', '__proto__.isAdmin'],
            ['a malformed value filter', 'emails[primary eq true'],
        ])(
            'should return 400 invalidValue when the patch path contains %s',
            async (_label, path) => {
                const { userModel } = ScimServiceArgumentsMock;

                await expect(
                    service.patchUser({
                        account: mockScimAccount,
                        userUuid: mockUser.userUuid,
                        organizationUuid: mockUser.organizationUuid,
                        patchOp: {
                            schemas: [ScimSchemaType.PATCH],
                            Operations: [{ op: 'Add', path, value: true }],
                        },
                    }),
                ).rejects.toMatchObject({
                    status: '400',
                    scimType: 'invalidValue',
                });

                expect(userModel.updateUser).not.toHaveBeenCalled();
            },
        );
    });

    describe('createGroup', () => {
        const createdGroup: GroupWithMembers = {
            uuid: 'group-uuid',
            name: 'Data Platform',
            createdAt: new Date('2024-01-01'),
            createdByUserUuid: null,
            updatedAt: new Date('2024-01-01'),
            updatedByUserUuid: null,
            organizationUuid: mockUser.organizationUuid,
            members: [],
            memberUuids: [],
        };

        test('should accept schema extensions alongside the core group schema', async () => {
            const createGroup = vi.fn().mockResolvedValue(createdGroup);
            const groupService = new ScimService({
                ...ScimServiceArgumentsMock,
                groupsModel: {
                    find: vi.fn().mockResolvedValue({ data: [] }),
                    createGroup,
                } as never,
            });

            await expect(
                groupService.createGroup(
                    mockScimAccount,
                    mockUser.organizationUuid,
                    {
                        schemas: [
                            ScimSchemaType.GROUP,
                            'urn:example:params:scim:schemas:extension:2.0:Group',
                        ],
                        displayName: createdGroup.name,
                        members: [],
                    },
                ),
            ).resolves.toMatchObject({
                schemas: [ScimSchemaType.GROUP],
                displayName: createdGroup.name,
            });

            expect(createGroup).toHaveBeenCalledOnce();
        });

        test.each([
            { name: 'an empty array', schemas: [] },
            {
                name: 'an extension without the core group schema',
                schemas: [
                    'urn:example:params:scim:schemas:extension:2.0:Group',
                ],
            },
        ])('should reject $name', async ({ schemas }) => {
            const find = vi.fn();
            const createGroup = vi.fn();
            const groupService = new ScimService({
                ...ScimServiceArgumentsMock,
                groupsModel: {
                    find,
                    createGroup,
                } as never,
            });

            await expect(
                groupService.createGroup(
                    mockScimAccount,
                    mockUser.organizationUuid,
                    {
                        schemas,
                        displayName: createdGroup.name,
                        members: [],
                    },
                ),
            ).rejects.toMatchObject({
                detail: `schemas must include ${ScimSchemaType.GROUP}`,
                status: '400',
                scimType: 'invalidValue',
            });

            expect(find).not.toHaveBeenCalled();
            expect(createGroup).not.toHaveBeenCalled();
        });
    });

    describe('group default user spaces', () => {
        const existingMember = {
            userUuid: 'existing-user-uuid',
            email: 'existing@example.com',
            firstName: 'Existing',
            lastName: 'User',
            isInternal: false,
        };
        const addedMember = {
            userUuid: 'added-user-uuid',
            email: 'added@example.com',
            firstName: 'Added',
            lastName: 'User',
            isInternal: false,
        };
        const existingGroup: GroupWithMembers = {
            uuid: 'group-uuid',
            name: 'Data Platform',
            createdAt: new Date('2024-01-01'),
            createdByUserUuid: null,
            updatedAt: new Date('2024-01-01'),
            updatedByUserUuid: null,
            organizationUuid: mockUser.organizationUuid,
            members: [existingMember],
            memberUuids: [existingMember.userUuid],
        };
        const updatedGroup: GroupWithMembers = {
            ...existingGroup,
            members: [existingMember, addedMember],
            memberUuids: [existingMember.userUuid, addedMember.userUuid],
        };

        test('should ensure default user spaces for every member when creating a group', async () => {
            const { userService } = ScimServiceArgumentsMock;
            const createdGroup: GroupWithMembers = {
                ...updatedGroup,
                members: [existingMember, addedMember],
            };
            const groupService = new ScimService({
                ...ScimServiceArgumentsMock,
                groupsModel: {
                    find: vi.fn().mockResolvedValue({ data: [] }),
                    createGroup: vi.fn().mockResolvedValue(createdGroup),
                } as never,
            });

            await groupService.createGroup(
                mockScimAccount,
                mockUser.organizationUuid,
                {
                    schemas: [ScimSchemaType.GROUP],
                    displayName: createdGroup.name,
                    members: createdGroup.memberUuids.map((userUuid) => ({
                        value: userUuid,
                    })),
                },
            );

            expect(
                userService.ensureDefaultUserSpacesForUser,
            ).toHaveBeenCalledTimes(2);
            expect(
                userService.ensureDefaultUserSpacesForUser,
            ).toHaveBeenCalledWith({
                userUuid: existingMember.userUuid,
                organizationUuid: mockUser.organizationUuid,
            });
            expect(
                userService.ensureDefaultUserSpacesForUser,
            ).toHaveBeenCalledWith({
                userUuid: addedMember.userUuid,
                organizationUuid: mockUser.organizationUuid,
            });
        });

        test('should ensure default user spaces only for added members when replacing a group', async () => {
            const { userService } = ScimServiceArgumentsMock;
            const groupService = new ScimService({
                ...ScimServiceArgumentsMock,
                groupsModel: {
                    getGroup: vi.fn().mockResolvedValue(existingGroup),
                    find: vi.fn().mockResolvedValue({ data: [] }),
                    updateGroup: vi.fn().mockResolvedValue({
                        before: existingGroup,
                        after: updatedGroup,
                    }),
                } as never,
            });

            await groupService.replaceGroup(
                mockScimAccount,
                mockUser.organizationUuid,
                existingGroup.uuid,
                {
                    schemas: [ScimSchemaType.GROUP],
                    displayName: updatedGroup.name,
                    members: updatedGroup.memberUuids.map((userUuid) => ({
                        value: userUuid,
                    })),
                },
            );

            expect(
                userService.ensureDefaultUserSpacesForUser,
            ).toHaveBeenCalledExactlyOnceWith({
                userUuid: addedMember.userUuid,
                organizationUuid: mockUser.organizationUuid,
            });
        });

        test('should ensure default user spaces only for added members when patching a group', async () => {
            const { userService } = ScimServiceArgumentsMock;
            const groupService = new ScimService({
                ...ScimServiceArgumentsMock,
                groupsModel: {
                    getGroup: vi.fn().mockResolvedValue(existingGroup),
                    updateGroup: vi.fn(
                        async ({
                            buildUpdate,
                        }: {
                            buildUpdate: (group: GroupWithMembers) => unknown;
                        }) => {
                            buildUpdate(existingGroup);
                            return {
                                before: existingGroup,
                                after: updatedGroup,
                            };
                        },
                    ),
                } as never,
            });

            await groupService.updateGroup(
                mockScimAccount,
                mockUser.organizationUuid,
                existingGroup.uuid,
                {
                    schemas: [ScimSchemaType.PATCH],
                    Operations: [
                        {
                            op: 'Replace',
                            path: 'members',
                            value: updatedGroup.memberUuids.map((userUuid) => ({
                                value: userUuid,
                            })),
                        },
                    ],
                },
            );

            expect(
                userService.ensureDefaultUserSpacesForUser,
            ).toHaveBeenCalledExactlyOnceWith({
                userUuid: addedMember.userUuid,
                organizationUuid: mockUser.organizationUuid,
            });
        });
    });

    describe('updateGroup', () => {
        const mockGroup: GroupWithMembers = {
            uuid: 'group-uuid',
            name: 'Data Platform',
            createdAt: new Date('2024-01-01'),
            createdByUserUuid: null,
            updatedAt: new Date('2024-01-01'),
            updatedByUserUuid: null,
            organizationUuid: mockUser.organizationUuid,
            members: [],
            memberUuids: [],
        };

        const patchOp: ScimPatch = {
            schemas: [ScimSchemaType.PATCH],
            Operations: [
                {
                    op: 'Replace',
                    path: 'displayName',
                    value: 'Data Platform - BI - Explorer',
                },
            ],
        };

        const createServiceWithGroupError = (error: Error) =>
            new ScimService({
                ...ScimServiceArgumentsMock,
                groupsModel: {
                    getGroup: vi.fn().mockResolvedValue(mockGroup),
                    updateGroup: vi.fn(
                        async ({
                            buildUpdate,
                        }: {
                            buildUpdate: (group: GroupWithMembers) => unknown;
                        }) => {
                            buildUpdate(mockGroup);
                            throw error;
                        },
                    ),
                } as never,
            });

        test('should return 400 invalidValue when group update rejects invalid members', async () => {
            const groupService = createServiceWithGroupError(
                new ParameterError('Some provided user UUIDs are invalid'),
            );

            await expect(
                groupService.updateGroup(
                    mockScimAccount,
                    mockUser.organizationUuid,
                    mockGroup.uuid,
                    patchOp,
                ),
            ).rejects.toMatchObject({
                detail: 'Some provided user UUIDs are invalid',
                status: '400',
                scimType: 'invalidValue',
            });
        });

        test('should return 404 noTarget when model cannot find the group', async () => {
            const groupService = createServiceWithGroupError(
                new NotFoundError('No group found'),
            );

            await expect(
                groupService.updateGroup(
                    mockScimAccount,
                    mockUser.organizationUuid,
                    mockGroup.uuid,
                    patchOp,
                ),
            ).rejects.toMatchObject({
                detail: `Group with UUID ${mockGroup.uuid} not found`,
                status: '404',
                scimType: 'noTarget',
            });
        });

        test('should preserve SCIM errors', async () => {
            const groupService = createServiceWithGroupError(
                new ScimError({
                    detail: 'displayName is required',
                    status: 400,
                    scimType: 'invalidValue',
                }),
            );

            await expect(
                groupService.updateGroup(
                    mockScimAccount,
                    mockUser.organizationUuid,
                    mockGroup.uuid,
                    patchOp,
                ),
            ).rejects.toMatchObject({
                detail: 'displayName is required',
                status: '400',
                scimType: 'invalidValue',
            });
        });

        test('should return 400 invalidValue when the patch path contains a forbidden key', async () => {
            const groupService = createServiceWithGroupError(
                new Error('updateGroup should not be reached'),
            );

            await expect(
                groupService.updateGroup(
                    mockScimAccount,
                    mockUser.organizationUuid,
                    mockGroup.uuid,
                    {
                        schemas: [ScimSchemaType.PATCH],
                        Operations: [
                            {
                                op: 'Add',
                                path: '__proto__.isAdmin',
                                value: true,
                            },
                        ],
                    },
                ),
            ).rejects.toMatchObject({
                status: '400',
                scimType: 'invalidValue',
            });
        });

        const patchMembers = async (
            memberUuids: string[],
            Operations: ScimPatch['Operations'],
        ) => {
            const group: GroupWithMembers = {
                ...mockGroup,
                memberUuids,
                members: memberUuids.map((userUuid) => ({
                    userUuid,
                    email: `${userUuid}@example.com`,
                    firstName: 'Test',
                    lastName: 'User',
                    isInternal: false,
                })),
            };
            const groupsModel: Pick<GroupsModel, 'getGroup' | 'updateGroup'> = {
                getGroup: async () => group,
                updateGroup: async ({ buildUpdate }) => {
                    const { members = group.members } = buildUpdate(group);
                    const kept = members.map((member) => member.userUuid);
                    const after = {
                        ...group,
                        memberUuids: kept,
                        members: group.members.filter((member) =>
                            kept.includes(member.userUuid),
                        ),
                    };
                    return { before: group, after };
                },
            };
            const patched = await new ScimService({
                ...ScimServiceArgumentsMock,
                groupsModel: groupsModel as GroupsModel,
            }).updateGroup(
                mockScimAccount,
                mockUser.organizationUuid,
                group.uuid,
                { schemas: [ScimSchemaType.PATCH], Operations },
            );
            return patched.members?.map((member) => member.value);
        };

        test('hides service account members and keeps them on writes', async () => {
            const [human, serviceAccount] = ['a', 's'].map((userUuid) => ({
                userUuid,
                email: userUuid === 's' ? '' : 'a@example.com',
                firstName: 'Test',
                lastName: '',
                isInternal: userUuid === 's',
            }));
            const group: GroupWithMembers = {
                ...mockGroup,
                memberUuids: [human.userUuid, serviceAccount.userUuid],
                members: [human, serviceAccount],
            };
            const written: Array<string[] | undefined> = [];
            const groupsModel = {
                getGroup: async () => group,
                getGroupWithMembers: async () => group,
                find: async () => ({ data: [] }),
                updateGroup: async ({
                    buildUpdate,
                }: Parameters<GroupsModel['updateGroup']>[0]) => {
                    written.push(
                        buildUpdate(group).members?.map((m) => m.userUuid),
                    );
                    return { before: group, after: group };
                },
            };
            const scimService = new ScimService({
                ...ScimServiceArgumentsMock,
                groupsModel: groupsModel as never,
            });
            const target = [
                mockScimAccount,
                mockUser.organizationUuid,
                group.uuid,
            ] as const;

            const read = await scimService.getGroup(...target);
            await scimService.updateGroup(...target, {
                schemas: [ScimSchemaType.PATCH],
                Operations: [{ op: 'remove', path: 'members[value eq "a"]' }],
            });
            await scimService.replaceGroup(...target, {
                schemas: [ScimSchemaType.GROUP],
                displayName: group.name,
                members: [{ value: 'a' }],
            });

            expect(read.members?.map((member) => member.value)).toEqual(['a']);
            expect(written).toEqual([['s'], ['a', 's']]);
        });

        test('never lets a write add a service account', async () => {
            const group: GroupWithMembers = {
                ...mockGroup,
                memberUuids: [],
                members: [],
            };
            const allowed: Array<boolean | undefined> = [];
            const record = async ({
                allowServiceAccounts,
            }: {
                allowServiceAccounts?: boolean;
            }) => {
                allowed.push(allowServiceAccounts);
                return { ...group, before: group, after: group };
            };
            const scimService = new ScimService({
                ...ScimServiceArgumentsMock,
                groupsModel: {
                    getGroup: async () => group,
                    find: async () => ({ data: [] }),
                    createGroup: record,
                    updateGroup: record,
                } as never,
            });
            const target = [
                mockScimAccount,
                mockUser.organizationUuid,
                group.uuid,
            ] as const;
            const body: ScimUpsertGroup = {
                schemas: [ScimSchemaType.GROUP],
                displayName: group.name,
                members: [{ value: 's' }],
            };

            await scimService.createGroup(
                mockScimAccount,
                mockUser.organizationUuid,
                body,
            );
            await scimService.replaceGroup(...target, body);
            await scimService.updateGroup(...target, {
                schemas: [ScimSchemaType.PATCH],
                Operations: [
                    { op: 'add', path: 'members', value: [{ value: 's' }] },
                ],
            });

            expect(allowed).toEqual([false, false, false]);
        });

        test.each<[string, string[], ScimPatch['Operations'], string[]]>([
            [
                'Entra value list',
                ['a', 'b'],
                [{ op: 'Remove', path: 'members', value: [{ value: 'a' }] }],
                ['b'],
            ],
            [
                'Entra value list with a null $ref',
                ['a', 'b'],
                [
                    {
                        op: 'Remove',
                        path: 'members',
                        value: [{ $ref: null, value: 'a' }],
                    },
                ],
                ['b'],
            ],
            [
                'Entra value list naming the last member',
                ['a'],
                [{ op: 'Remove', path: 'members', value: [{ value: 'a' }] }],
                [],
            ],
            [
                'standard path filter',
                ['a', 'b'],
                [{ op: 'remove', path: 'members[value eq "a"]' }],
                ['b'],
            ],
            [
                'standard path filter matching the last member',
                ['a'],
                [{ op: 'remove', path: 'members[value eq "a"]' }],
                [],
            ],
            ['no filter', ['a', 'b'], [{ op: 'remove', path: 'members' }], []],
            [
                'no filter and a null value',
                ['a', 'b'],
                [{ op: 'remove', path: 'members', value: null }],
                [],
            ],
            [
                'empty value list',
                ['a', 'b'],
                [{ op: 'remove', path: 'members', value: [] }],
                ['a', 'b'],
            ],
            [
                'path filter after the group is already empty',
                ['a'],
                [
                    { op: 'remove', path: 'members' },
                    { op: 'remove', path: 'members[value eq "a"]' },
                ],
                [],
            ],
        ])(
            'should remove members: %s',
            async (_, memberUuids, operations, expected) => {
                expect(await patchMembers(memberUuids, operations)).toEqual(
                    expected,
                );
            },
        );
    });

    describe('parseRoleId', () => {
        test('should parse role ID without colon as organization role', () => {
            const roleId = 'admin';
            const result = ScimService.parseRoleId(roleId);

            expect(result).toEqual({
                roleUuid: 'admin',
                projectUuid: undefined,
            });
        });

        test('should parse role ID with colon as project role', () => {
            const roleId = 'project-uuid-123:viewer';
            const result = ScimService.parseRoleId(roleId);

            expect(result).toEqual({
                roleUuid: 'viewer',
                projectUuid: 'project-uuid-123',
            });
        });

        test('should handle custom role UUID with colon', () => {
            const roleId = 'project-uuid-456:custom-role-uuid-789';
            const result = ScimService.parseRoleId(roleId);

            expect(result).toEqual({
                roleUuid: 'custom-role-uuid-789',
                projectUuid: 'project-uuid-456',
            });
        });

        test('should handle empty string as role ID', () => {
            const roleId = '';
            const result = ScimService.parseRoleId(roleId);

            expect(result).toEqual({
                roleUuid: '',
                projectUuid: undefined,
            });
        });

        test('should handle role ID with multiple colons', () => {
            const roleId = 'project:with:colons:role-id';
            const result = ScimService.parseRoleId(roleId);

            // Only splits on the first colon, so everything after becomes the roleUuid
            expect(result).toEqual({
                roleUuid: 'with:colons:role-id',
                projectUuid: 'project',
            });
        });
    });

    describe('validateRolesArray', () => {
        const validRoleValues = [
            'admin',
            'editor',
            'viewer',
            'project-1-uuid:admin',
            'project-1-uuid:viewer',
            'project-2-uuid:custom-role-uuid',
        ];

        test('should validate a correct roles array', () => {
            const roles = [
                {
                    value: 'admin',
                    display: 'Admin',
                    type: 'Organization',
                    primary: true,
                },
                {
                    value: 'project-1-uuid:viewer',
                    display: 'Project 1 - Viewer',
                    type: 'Project - Project 1',
                    primary: false,
                },
            ];

            expect(() => {
                ScimService.validateRolesArray(roles, validRoleValues);
            }).not.toThrow();
        });

        test('should not throw error for empty roles array (skip updates)', () => {
            expect(() => {
                ScimService.validateRolesArray([], validRoleValues);
            }).not.toThrow();
        });

        test('should throw error for invalid role values', () => {
            const roles = [
                {
                    value: 'invalid-role',
                    display: 'Invalid Role',
                    type: 'Organization',
                    primary: true,
                },
            ];

            expect(() => {
                ScimService.validateRolesArray(roles, validRoleValues);
            }).toThrow('Invalid role values: invalid-role');
        });

        test('should throw error for no organization role', () => {
            const roles = [
                {
                    value: 'project-1-uuid:admin',
                    display: 'Project 1 - Admin',
                    type: 'Project - Project 1',
                    primary: false,
                },
            ];

            expect(() => {
                ScimService.validateRolesArray(roles, validRoleValues);
            }).toThrow(
                'Roles array must contain exactly one organization role, found 0',
            );
        });

        test('should throw error for multiple organization roles', () => {
            const roles = [
                {
                    value: 'admin',
                    display: 'Admin',
                    type: 'Organization',
                    primary: true,
                },
                {
                    value: 'editor',
                    display: 'Editor',
                    type: 'Organization',
                    primary: false,
                },
            ];

            expect(() => {
                ScimService.validateRolesArray(roles, validRoleValues);
            }).toThrow(
                'Roles array must contain exactly one organization role, found 2',
            );
        });

        test('should throw error for duplicate project roles', () => {
            const roles = [
                {
                    value: 'admin',
                    display: 'Admin',
                    type: 'Organization',
                    primary: true,
                },
                {
                    value: 'project-1-uuid:admin',
                    display: 'Project 1 - Admin',
                    type: 'Project - Project 1',
                    primary: false,
                },
                {
                    value: 'project-1-uuid:viewer',
                    display: 'Project 1 - Viewer',
                    type: 'Project - Project 1',
                    primary: false,
                },
            ];

            expect(() => {
                ScimService.validateRolesArray(roles, validRoleValues);
            }).toThrow(
                'Roles array can only contain one role per project. Duplicate project UUIDs: project-1-uuid',
            );
        });

        test('should dedupe identical organization roles (Entra PATCH Add on top of existing role)', () => {
            const roles = [
                {
                    value: 'admin',
                    display: 'Admin',
                    type: 'Organization',
                    primary: true,
                },
                {
                    value: 'admin',
                    display: 'Admin',
                    type: 'Organization',
                    primary: false,
                },
            ];

            const result = ScimService.validateRolesArray(
                roles,
                validRoleValues,
            );
            expect(result).toHaveLength(1);
            expect(result[0].value).toBe('admin');
        });

        test('should dedupe identical project roles', () => {
            const roles = [
                {
                    value: 'admin',
                    display: 'Admin',
                    type: 'Organization',
                    primary: true,
                },
                {
                    value: 'project-1-uuid:viewer',
                    display: 'Project 1 - Viewer',
                    type: 'Project - Project 1',
                    primary: false,
                },
                {
                    value: 'project-1-uuid:viewer',
                    display: 'Project 1 - Viewer',
                    type: 'Project - Project 1',
                    primary: false,
                },
            ];

            const result = ScimService.validateRolesArray(
                roles,
                validRoleValues,
            );
            expect(result).toHaveLength(2);
            expect(result.map((r) => r.value)).toEqual([
                'admin',
                'project-1-uuid:viewer',
            ]);
        });

        test('should still throw for two different organization roles after dedupe', () => {
            const roles = [
                {
                    value: 'admin',
                    display: 'Admin',
                    type: 'Organization',
                    primary: true,
                },
                {
                    value: 'admin',
                    display: 'Admin',
                    type: 'Organization',
                    primary: false,
                },
                {
                    value: 'editor',
                    display: 'Editor',
                    type: 'Organization',
                    primary: false,
                },
            ];

            expect(() => {
                ScimService.validateRolesArray(roles, validRoleValues);
            }).toThrow(
                'Roles array must contain exactly one organization role, found 2',
            );
        });

        test('should allow the exact project no-role sentinel', () => {
            const roles = [
                {
                    value: 'admin',
                    display: 'Admin',
                    type: 'Organization',
                    primary: true,
                },
                {
                    value: 'project-1-uuid:no-role',
                    display: 'Project 1 - No Role',
                    type: 'Project - Project 1',
                    primary: false,
                },
            ];

            expect(() => {
                ScimService.validateRolesArray(roles, validRoleValues);
            }).not.toThrow();
        });

        test.each(['no-role', 'invalid-no-role', ':no-role'])(
            'should reject invalid no-role value %s',
            (roleValue) => {
                expect(() => {
                    ScimService.validateRolesArray(
                        [
                            {
                                value: roleValue,
                                display: 'Invalid no-role value',
                                type: 'Organization',
                                primary: true,
                            },
                        ],
                        validRoleValues,
                    );
                }).toThrow(`Invalid role values: ${roleValue}`);
            },
        );
    });

    describe('parseRoleId and generateRoleId integration', () => {
        test('should be able to round-trip organization role', () => {
            const mock = {
                roleUuid: 'admin',
            };
            const id = ScimService.generateRoleId(mock);
            expect(id).toBe('admin');
            expect(ScimService.parseRoleId(id)).toEqual(mock);
        });

        test('should be able to round-trip project role', () => {
            const mock = {
                roleUuid: 'viewer',
                projectUuid: 'project-uuid-123',
            };
            const id = ScimService.generateRoleId(mock);
            expect(id).toBe('project-uuid-123:viewer');
            expect(ScimService.parseRoleId(id)).toEqual(mock);
        });

        test('should be able to round-trip project custom role', () => {
            const mock = {
                roleUuid: 'custom-role-uuid-789',
                projectUuid: 'project-uuid-123',
            };
            const id = ScimService.generateRoleId(mock);
            expect(id).toBe('project-uuid-123:custom-role-uuid-789');
            expect(ScimService.parseRoleId(id)).toEqual(mock);
        });
    });

    describe('convertScimToKnexPagination', () => {
        test('should return correct pagination for valid startIndex multiple of count', () => {
            const result = ScimService.convertScimToKnexPagination(1, 10);
            expect(result).toEqual({ pageSize: 10, page: 1 });
        });

        test('should treat startIndex as 1 if less than 1', () => {
            const result = ScimService.convertScimToKnexPagination(-5, 10);
            expect(result).toEqual({ pageSize: 10, page: 1 });
        });

        test('should return correct pagination for valid startIndex not multiple of count', () => {
            expect(ScimService.convertScimToKnexPagination(11, 10)).toEqual({
                pageSize: 10,
                page: 2,
            });
            expect(ScimService.convertScimToKnexPagination(21, 10)).toEqual({
                pageSize: 10,
                page: 3,
            });
            expect(ScimService.convertScimToKnexPagination(1, 2)).toEqual({
                pageSize: 2,
                page: 1,
            });
            expect(ScimService.convertScimToKnexPagination(3, 2)).toEqual({
                pageSize: 2,
                page: 2,
            });
            expect(ScimService.convertScimToKnexPagination(11, 2)).toEqual({
                pageSize: 2,
                page: 6,
            });
            expect(ScimService.convertScimToKnexPagination(51, 50)).toEqual({
                pageSize: 50,
                page: 2,
            });
            expect(ScimService.convertScimToKnexPagination(101, 50)).toEqual({
                pageSize: 50,
                page: 3,
            });
        });

        test('should throw error for invalid startIndex not multiple of count', () => {
            expect(() =>
                ScimService.convertScimToKnexPagination(2, 10),
            ).toThrow();
            expect(() =>
                ScimService.convertScimToKnexPagination(22, 10),
            ).toThrow();
            expect(() =>
                ScimService.convertScimToKnexPagination(2, 2),
            ).toThrow();
        });
    });

    describe('Discovery Endpoints', () => {
        describe('getServiceProviderConfig', () => {
            test('should return correct service provider config', async () => {
                const config = ScimService.getServiceProviderConfig();

                expect(config).toEqual({
                    schemas: [ScimSchemaType.SERVICE_PROVIDER_CONFIG],
                    documentationUri: 'https://docs.lightdash.com/guides/scim',
                    patch: { supported: true },
                    bulk: { supported: false },
                    filter: { supported: true, maxResults: 200 },
                    changePassword: { supported: false },
                    sort: { supported: false },
                    etag: { supported: false },
                    authenticationSchemes: [
                        {
                            type: 'oauthbearertoken',
                            name: 'OAuth Bearer Token',
                            description:
                                'Authentication scheme using the OAuth 2.0 Bearer Token standard',
                            primary: true,
                        },
                    ],
                });
            });
        });

        describe('getSchemas', () => {
            test('should return correct schemas array', async () => {
                const schemasResponse = ScimService.getSchemas();

                expect(schemasResponse.schemas).toEqual([
                    ScimSchemaType.LIST_RESPONSE,
                ]);
                expect(schemasResponse.totalResults).toBe(6);
                expect(schemasResponse.itemsPerPage).toBe(6);
                expect(schemasResponse.startIndex).toBe(1);
                expect(schemasResponse.Resources).toHaveLength(6);
                expect(schemasResponse.Resources.map((s) => s.id)).toEqual([
                    ScimSchemaType.USER,
                    ScimSchemaType.GROUP,
                    ScimSchemaType.ROLE,
                    ScimSchemaType.LIGHTDASH_USER_EXTENSION,
                    ScimSchemaType.SERVICE_PROVIDER_CONFIG,
                    ScimSchemaType.RESOURCE_TYPE,
                ]);

                // Test User schema
                const userSchema = schemasResponse.Resources.find(
                    (s) => s.id === ScimSchemaType.USER,
                );
                expect(userSchema).toBeDefined();
                expect(userSchema!.name).toBe('User');
                expect(userSchema!.attributes).toContainEqual(
                    expect.objectContaining({
                        name: 'userName',
                        type: 'string',
                        required: true,
                        uniqueness: 'server',
                    }),
                );

                // Test Group schema
                const groupSchema = schemasResponse.Resources.find(
                    (s) => s.id === ScimSchemaType.GROUP,
                );
                expect(groupSchema).toBeDefined();
                expect(groupSchema!.name).toBe('Group');
                expect(groupSchema!.attributes).toContainEqual(
                    expect.objectContaining({
                        name: 'displayName',
                        type: 'string',
                        required: true,
                    }),
                );

                // Test Lightdash extension schema
                const extensionSchema = schemasResponse.Resources.find(
                    (s) => s.id === ScimSchemaType.LIGHTDASH_USER_EXTENSION,
                );
                expect(extensionSchema).toBeDefined();
                expect(extensionSchema!.name).toBe('Lightdash User Extension');
                expect(extensionSchema!.attributes).toContainEqual(
                    expect.objectContaining({
                        name: 'role',
                        type: 'string',
                        canonicalValues: [
                            'admin',
                            'editor',
                            'interactive_viewer',
                            'viewer',
                        ],
                    }),
                );

                // Test ServiceProviderConfig schema
                const serviceProviderConfigSchema =
                    schemasResponse.Resources.find(
                        (s) => s.id === ScimSchemaType.SERVICE_PROVIDER_CONFIG,
                    );
                expect(serviceProviderConfigSchema).toBeDefined();
                expect(serviceProviderConfigSchema!.name).toBe(
                    'Service Provider Configuration',
                );
                expect(serviceProviderConfigSchema!.attributes).toContainEqual(
                    expect.objectContaining({
                        name: 'documentationUri',
                        type: 'reference',
                        required: false,
                    }),
                );

                // Test ResourceType schema
                const resourceTypeSchema = schemasResponse.Resources.find(
                    (s) => s.id === ScimSchemaType.RESOURCE_TYPE,
                );
                expect(resourceTypeSchema).toBeDefined();
                expect(resourceTypeSchema!.name).toBe('Resource Type');
                expect(resourceTypeSchema!.attributes).toContainEqual(
                    expect.objectContaining({
                        name: 'name',
                        type: 'string',
                        required: true,
                    }),
                );
            });
        });

        describe('getResourceTypes', () => {
            test('should return correct resource types as array', async () => {
                const resourceTypesResponse = ScimService.getResourceTypes();

                expect(resourceTypesResponse.schemas).toEqual([
                    ScimSchemaType.LIST_RESPONSE,
                ]);
                expect(resourceTypesResponse.totalResults).toBe(3);
                expect(resourceTypesResponse.itemsPerPage).toBe(3);
                expect(resourceTypesResponse.startIndex).toBe(1);
                expect(resourceTypesResponse.Resources).toHaveLength(3);

                // Test User resource type
                const userResourceType = resourceTypesResponse.Resources.find(
                    (rt) => rt.name === 'User',
                );
                expect(userResourceType).toEqual({
                    schemas: [ScimSchemaType.RESOURCE_TYPE],
                    id: 'User',
                    name: 'User',
                    description: 'User Account',
                    endpoint: '/Users',
                    schema: ScimSchemaType.USER,
                    schemaExtensions: [
                        {
                            schema: ScimSchemaType.LIGHTDASH_USER_EXTENSION,
                            required: false,
                        },
                    ],
                    meta: {
                        resourceType: 'ResourceType',
                        location: expect.stringContaining(
                            '/api/v1/scim/v2/ResourceTypes/User',
                        ),
                    },
                });

                // Test Group resource type
                const groupResourceType = resourceTypesResponse.Resources.find(
                    (rt) => rt.name === 'Group',
                );
                expect(groupResourceType).toEqual({
                    schemas: [ScimSchemaType.RESOURCE_TYPE],
                    id: 'Group',
                    name: 'Group',
                    description: 'Group',
                    endpoint: '/Groups',
                    schema: ScimSchemaType.GROUP,
                    meta: {
                        resourceType: 'ResourceType',
                        location: expect.stringContaining(
                            '/api/v1/scim/v2/ResourceTypes/Group',
                        ),
                    },
                });
            });
        });
    });

    describe('Roles', () => {
        describe('listRoles', () => {
            test('should return system roles', async () => {
                const organizationUuid = 'test-org-uuid';

                const result = await service.listRoles({
                    organizationUuid,
                });

                expect(result).toEqual({
                    schemas: [ScimSchemaType.LIST_RESPONSE],
                    totalResults: 21,
                    itemsPerPage: 100,
                    startIndex: 1,
                    Resources: expect.arrayContaining([
                        expect.objectContaining({
                            schemas: [ScimSchemaType.ROLE],
                            value: expect.any(String),
                            display: expect.any(String),
                            type: expect.any(String),
                            supported: true,
                            meta: expect.objectContaining({
                                resourceType: 'Role',
                                location: expect.stringContaining(
                                    '/api/v1/scim/v2/Roles/',
                                ),
                            }),
                        }),
                    ]),
                });

                // Verify we have the expected number of roles
                expect(result.Resources).toHaveLength(21);

                // Verify some specific role values
                const roleValues = result.Resources.map((role) => role.value);
                expect(roleValues).toContain('admin'); // org-level system role
                expect(roleValues).toContain('viewer'); // org-level system role
                expect(roleValues).toContain('editor'); // org-level system role
                expect(roleValues).toContain('project-1-uuid:admin'); // project-level system role
                expect(roleValues).toContain(
                    'project-1-uuid:custom-role-1-uuid',
                ); // project-level custom role
                expect(roleValues).toContain('project-2-uuid:admin'); // project-level system role
                expect(roleValues).toContain(
                    'project-2-uuid:custom-role-2-uuid',
                ); // project-level custom role
                expect(roleValues).toContain(
                    mockOrganizationCustomRole.roleUuid,
                );
                expect(roleValues).not.toContain(
                    `project-1-uuid:${mockOrganizationCustomRole.roleUuid}`,
                );

                // Verify we don't have preview project roles
                const previewRoles = roleValues.filter((value) =>
                    value.includes('preview-project-uuid'),
                );
                expect(previewRoles).toHaveLength(0);
            });
        });

        describe('getRole', () => {
            test('should return a specific role by ID', async () => {
                const organizationUuid = 'test-org-uuid';
                const roleId = 'admin';

                const result = await service.getRole(organizationUuid, roleId);

                expect(result).toEqual({
                    schemas: [ScimSchemaType.ROLE],
                    id: 'admin',
                    value: 'admin',
                    display: 'Admin',
                    type: expect.any(String),
                    supported: true,
                    meta: {
                        resourceType: 'Role',
                        created: undefined, // System roles don't have creation dates
                        lastModified: undefined, // System roles don't have modification dates
                        location: expect.stringContaining(
                            '/api/v1/scim/v2/Roles/admin',
                        ),
                    },
                });
            });

            test('should return an organization-level custom role by UUID', async () => {
                const result = await service.getRole(
                    'test-org-uuid',
                    mockOrganizationCustomRole.roleUuid,
                );

                expect(result).toEqual({
                    schemas: [ScimSchemaType.ROLE],
                    id: mockOrganizationCustomRole.roleUuid,
                    value: mockOrganizationCustomRole.roleUuid,
                    display: mockOrganizationCustomRole.name,
                    type: 'Organization',
                    supported: true,
                    meta: {
                        resourceType: 'Role',
                        created: mockOrganizationCustomRole.createdAt,
                        lastModified: mockOrganizationCustomRole.updatedAt,
                        location: expect.stringContaining(
                            `/api/v1/scim/v2/Roles/${mockOrganizationCustomRole.roleUuid}`,
                        ),
                    },
                });
            });

            test('should return a specific project-level role by composite ID', async () => {
                const organizationUuid = 'test-org-uuid';
                const roleId = 'project-1-uuid:admin';

                const result = await service.getRole(organizationUuid, roleId);

                expect(result).toEqual({
                    schemas: [ScimSchemaType.ROLE],
                    id: 'project-1-uuid:admin',
                    value: 'project-1-uuid:admin',
                    display: 'Analytics Project - Admin',
                    type: expect.any(String),
                    supported: true,
                    meta: {
                        resourceType: 'Role',
                        created: undefined, // System roles don't have creation dates
                        lastModified: undefined, // System roles don't have modification dates
                        location: expect.stringContaining(
                            '/api/v1/scim/v2/Roles/project-1-uuid:admin',
                        ),
                    },
                });
            });

            test('should throw error for non-existent role', async () => {
                const organizationUuid = 'test-org-uuid';
                const roleId = 'non-existent-role';

                await expect(
                    service.getRole(organizationUuid, roleId),
                ).rejects.toThrow('Role with ID non-existent-role not found');
            });
        });
    });
});
