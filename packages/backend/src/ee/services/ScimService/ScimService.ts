import { subject } from '@casl/ability';
import {
    Account,
    AlreadyExistsError,
    CommercialFeatureFlags,
    ForbiddenError,
    getErrorMessage,
    getSystemRoles,
    GroupWithMembers,
    isOrganizationMemberRole,
    isSystemRole,
    isValidEmailAddress,
    KnexPaginateArgs,
    KnexPaginatedData,
    LightdashUser,
    NotFoundError,
    OrganizationMemberProfile,
    OrganizationMemberRole,
    OrganizationMemberRoleLabels,
    ParameterError,
    ProjectType,
    Role,
    ScimCreateGroupRequest,
    ScimError,
    ScimGroup,
    ScimGroupMember,
    ScimListResponse,
    ScimRequestLog,
    ScimResourceType,
    ScimRole,
    ScimSchema,
    ScimSchemaAttribute,
    ScimSchemaType,
    ScimServiceProviderConfig,
    ScimUpsertGroup,
    ScimUpsertUser,
    ScimUser,
    ScimUserRole,
} from '@lightdash/common';
import * as Sentry from '@sentry/node';
import { groupBy } from 'es-toolkit/compat';
import {
    InvalidScimPatch,
    ScimResource as PatchLibScimResource,
    ScimPatch,
    scimPatch,
} from 'scim-patch';
import { parse } from 'scim2-parse-filter';
import { LightdashAnalytics } from '../../../analytics/LightdashAnalytics';
import { LightdashConfig } from '../../../config/parseConfig';
import { emitAuthAuditEvent } from '../../../logging/authAudit';
import { createActorFromAccount } from '../../../logging/caslAuditWrapper';
import { EmailModel } from '../../../models/EmailModel';
import { GroupsModel } from '../../../models/GroupsModel';
import { OpenIdIdentityModel } from '../../../models/OpenIdIdentitiesModel';
import { OrganizationMemberProfileModel } from '../../../models/OrganizationMemberProfileModel';
import { ProjectModel } from '../../../models/ProjectModel/ProjectModel';
import { RolesModel } from '../../../models/RolesModel';
import { UserModel } from '../../../models/UserModel';
import { assertHumanAgentPolicyMutation } from '../../../services/AgentPermissionService/assertHumanOnlyMutation';
import { BaseService } from '../../../services/BaseService';
import { recordGroupMembershipChange } from '../../../services/groupMembershipAudit';
import type { UserService } from '../../../services/UserService';
import { wrapSentryTransaction } from '../../../utils';
import { CommercialFeatureFlagModel } from '../../models/CommercialFeatureFlagModel';
import {
    CreateScimRequestLog,
    ScimRequestLogModel,
} from '../../models/ScimRequestLogModel';
import { ServiceAccountModel } from '../../models/ServiceAccountModel';

type ScimServiceArguments = {
    lightdashConfig: LightdashConfig;
    organizationMemberProfileModel: OrganizationMemberProfileModel;
    userModel: UserModel;
    userService: UserService;
    emailModel: EmailModel;
    analytics: LightdashAnalytics;
    groupsModel: GroupsModel;
    serviceAccountModel: ServiceAccountModel;
    commercialFeatureFlagModel: CommercialFeatureFlagModel;
    rolesModel: RolesModel;
    projectModel: ProjectModel;
    openIdIdentityModel: OpenIdIdentityModel;
    scimRequestLogModel: ScimRequestLogModel;
};

const NO_ROLE_KEYWORD = 'no-role';

// Entra exposes roles[primary eq "True"].value as a target mapping, even
// though SCIM defines primary as a boolean. Normalize that specific filter
// so the patch library can match our standards-compliant primary: true value.
const normalizeScimPatchPath = (path: string): string =>
    path.replace(
        /roles\s*\[\s*primary\s+eq\s+["']true["']\s*\]/gi,
        'roles[primary eq true]',
    );

// Entra removes members with a value list rather than a path filter. The patch
// library only removes exact copies of stored members, so match on id here.
const applyGroupPatch = (
    group: ScimGroup,
    operations: ScimPatch['Operations'],
): ScimGroup =>
    operations.reduce<ScimGroup>((patchedGroup, operation) => {
        if (
            operation.op.toLowerCase() === 'remove' &&
            operation.path === 'members' &&
            Array.isArray(operation.value)
        ) {
            const removedIds = new Set(
                operation.value.map((member) => member?.value),
            );
            return {
                ...patchedGroup,
                members: (patchedGroup.members ?? []).filter(
                    (member) => !removedIds.has(member.value),
                ),
            };
        }
        // The patch library drops members once nobody is left
        return {
            members: [],
            ...(scimPatch(patchedGroup, [operation]) as ScimGroup),
        };
    }, group);

export class ScimService extends BaseService {
    private readonly lightdashConfig: LightdashConfig;

    private readonly organizationMemberProfileModel: OrganizationMemberProfileModel;

    private readonly userModel: UserModel;

    private readonly userService: UserService;

    private readonly emailModel: EmailModel;

    private readonly analytics: LightdashAnalytics;

    private readonly groupsModel: GroupsModel;

    private readonly serviceAccountModel: ServiceAccountModel;

    private readonly commercialFeatureFlagModel: CommercialFeatureFlagModel;

    private readonly rolesModel: RolesModel;

    private readonly projectModel: ProjectModel;

    private readonly openIdIdentityModel: OpenIdIdentityModel;

    private readonly scimRequestLogModel: ScimRequestLogModel;

    constructor({
        lightdashConfig,
        organizationMemberProfileModel,
        userModel,
        userService,
        emailModel,
        analytics,
        groupsModel,
        serviceAccountModel,
        commercialFeatureFlagModel,
        rolesModel,
        projectModel,
        openIdIdentityModel,
        scimRequestLogModel,
    }: ScimServiceArguments) {
        super();
        this.lightdashConfig = lightdashConfig;
        this.organizationMemberProfileModel = organizationMemberProfileModel;
        this.userModel = userModel;
        this.userService = userService;
        this.emailModel = emailModel;
        this.analytics = analytics;
        this.groupsModel = groupsModel;
        this.serviceAccountModel = serviceAccountModel;
        this.commercialFeatureFlagModel = commercialFeatureFlagModel;
        this.rolesModel = rolesModel;
        this.projectModel = projectModel;
        this.openIdIdentityModel = openIdIdentityModel;
        this.scimRequestLogModel = scimRequestLogModel;
    }

    async createRequestLog(log: CreateScimRequestLog): Promise<void> {
        await this.scimRequestLogModel.create(log);
    }

    async getRequestLogs(
        account: Account,
        paginateArgs: KnexPaginateArgs,
    ): Promise<KnexPaginatedData<ScimRequestLog[]>> {
        this.throwForbiddenErrorOnNoPermission(account);
        return this.scimRequestLogModel.getPaginated({
            organizationUuid: account.organization.organizationUuid!,
            paginateArgs,
        });
    }

    private throwForbiddenErrorOnNoPermission(account: Account) {
        const auditedAbility = this.createAuditedAbility(account);
        if (
            auditedAbility.cannot(
                'manage',
                subject('Organization', {
                    organizationUuid: account.organization.organizationUuid!,
                }),
            )
        ) {
            throw new ForbiddenError('You do not have permission');
        }
    }

    // Service accounts are hidden from SCIM, so its writes must keep them.
    private static toMembersUpdate(
        current: GroupWithMembers,
        scimMembers: ScimGroupMember[],
    ): { userUuid: string }[] {
        return [
            ...scimMembers.map((member) => ({ userUuid: member.value })),
            ...current.members
                .filter((member) => member.isInternal)
                .map((member) => ({ userUuid: member.userUuid })),
        ];
    }

    private convertLightdashGroupToScimGroup(
        group: GroupWithMembers,
    ): ScimGroup {
        return {
            schemas: [ScimSchemaType.GROUP],
            id: group.uuid,
            displayName: group.name,
            members: group.members
                .filter((member) => !member.isInternal)
                .map((member) => ({
                    value: member.userUuid,
                    display: member.email,
                })),
            meta: {
                resourceType: 'Group',
                created: group.createdAt,
                lastModified: group.updatedAt,
                location: new URL(
                    `/api/v1/scim/v2/Groups/${group.uuid}`,
                    this.lightdashConfig.siteUrl,
                ).href,
            },
        };
    }

    private convertLightdashUserToScimUser(
        user: LightdashUser | OrganizationMemberProfile,
        userRoles: ScimUserRole[],
    ): ScimUser {
        const createdAt =
            'createdAt' in user ? user.createdAt : user.userCreatedAt;
        const updatedAt =
            'updatedAt' in user ? user.updatedAt : user.userUpdatedAt;

        // Create the base SCIM user
        const scimUser: ScimUser = {
            schemas: [ScimSchemaType.USER],
            id: user.userUuid,
            userName: user.email || '',
            name: {
                givenName: user.firstName,
                familyName: user.lastName,
            },
            active: user.isActive,
            emails: [
                {
                    value: user.email || '',
                    primary: true,
                },
            ],
            roles: userRoles,
            meta: {
                resourceType: 'User',
                created: createdAt,
                lastModified: updatedAt,
                location: new URL(
                    `/api/v1/scim/v2/Users/${user.userUuid}`,
                    this.lightdashConfig.siteUrl,
                ).href,
            },
        };

        // Add the Lightdash extension schema if the user has a role
        if (user.role) {
            scimUser.schemas.push(ScimSchemaType.LIGHTDASH_USER_EXTENSION);
            scimUser[ScimSchemaType.LIGHTDASH_USER_EXTENSION] = {
                role: user.role,
            };
        }

        return scimUser;
    }

    static getScimUserEmail(user: Pick<ScimUser, 'userName'>): string {
        // check if username is an email and make sure it's valid
        const username = user.userName;
        if (username && isValidEmailAddress(username)) {
            return username;
        }
        throw new ParameterError('Username must be a valid email');
    }

    static convertScimToKnexPagination(
        startIndex: number,
        count: number,
    ): { page: number; pageSize: number } {
        // Treat startIndex as 1 if less than 1
        const scimIndex = startIndex < 1 ? 1 : startIndex;

        // Ensure startIndex follows the valid pattern based on the count value.
        // eg: if count is 10 then startIndex needs to be 1, 11, 21, 31, etc.
        if ((scimIndex - 1) % count !== 0) {
            throw new ScimError({
                detail: `Invalid startIndex: ${scimIndex} must follow the pattern 1,${[
                    1, 2, 3,
                ].map((multiple) => count * multiple + 1)}, ...`,
                status: 400,
            });
        }

        // Calculate the page number: page 1 corresponds to startIndex = 1
        const page = Math.floor((scimIndex - 1) / count) + 1;

        return { page, pageSize: count };
    }

    private static getErrorStatus(error: unknown) {
        if (
            error instanceof Error &&
            `status` in error &&
            error.status &&
            typeof error.status === 'number'
        )
            return error.status;
        return undefined;
    }

    // Retrieve a single SCIM user by ID
    async getUser({
        account,
        userUuid,
        organizationUuid,
    }: {
        account: Account;
        userUuid: string;
        organizationUuid: string;
    }): Promise<ScimUser> {
        this.logger.info('SCIM: Getting user', { userUuid, organizationUuid });
        try {
            const auditedAbility = this.createAuditedAbility(account);
            if (
                auditedAbility.cannot(
                    'view',
                    subject('OrganizationMemberProfile', {
                        organizationUuid,
                        userUuid,
                        metadata: {
                            userUuid,
                        },
                    }),
                )
            ) {
                throw new ForbiddenError();
            }
            const user =
                await this.organizationMemberProfileModel.getOrganizationMemberByUuid(
                    organizationUuid,
                    userUuid,
                );
            this.logger.info('SCIM: Successfully retrieved user', {
                userUuid,
                organizationUuid,
                userEmail: user.email,
                isActive: user.isActive,
                role: user.role,
            });

            // Get user project roles
            const { allScimRoles } = await this.getAllRoles(organizationUuid);
            const userRoles = await this.getUserScimRoles(
                user,
                allScimRoles,
                organizationUuid,
            );

            // Construct SCIM-compliant response
            return this.convertLightdashUserToScimUser(user, userRoles);
        } catch (error) {
            if (error instanceof NotFoundError) {
                this.logger.warn(
                    'SCIM: user lookup failed — possible IdP cache drift',
                    {
                        userUuid,
                        organizationUuid,
                        operation: 'getUser',
                    },
                );
                throw new ScimError({
                    detail: `User with UUID ${userUuid} not found`,
                    status: 404,
                    scimType: 'noTarget',
                });
            }
            this.logger.error(
                `Failed to retrieve SCIM user: ${getErrorMessage(error)}`,
            );
            const scimError = new ScimError({
                detail: getErrorMessage(error),
                status: ScimService.getErrorStatus(error) ?? 404,
            });
            Sentry.captureException(scimError);
            throw scimError;
        }
    }

    // List all SCIM users in an organization
    async listUsers({
        account,
        organizationUuid,
        startIndex = 1,
        itemsPerPage = 100,
        filter,
    }: {
        account: Account;
        organizationUuid: string;
        startIndex?: number;
        itemsPerPage?: number;
        filter?: string;
    }): Promise<ScimListResponse<ScimUser>> {
        this.logger.info('SCIM: Listing users', {
            organizationUuid,
            startIndex,
            itemsPerPage,
            filter,
        });
        try {
            const auditedAbility = this.createAuditedAbility(account);
            if (
                auditedAbility.cannot(
                    'view',
                    subject('OrganizationMemberProfile', { organizationUuid }),
                )
            ) {
                throw new ForbiddenError();
            }
            const parsedFilter = filter ? parse(filter) : null;
            this.logger.info('SCIM: Parsed filter', { parsedFilter });

            // these columns map from the potential scim filter to the actual user columns
            const userColumnMapping = {
                userName: 'email',
                'name.givenName': 'first_name',
                'name.familyName': 'last_name',
                'emails.value': 'email',
            } as Record<string, string>;

            const exactMatchFilter =
                parsedFilter?.op === 'eq' &&
                parsedFilter?.attrPath in userColumnMapping
                    ? {
                          column: userColumnMapping[parsedFilter.attrPath],
                          value: `${parsedFilter.compValue}`, // converts to string
                      }
                    : undefined;

            const paginateArgs = ScimService.convertScimToKnexPagination(
                startIndex,
                itemsPerPage,
            );

            const { pagination, data: members } =
                await this.organizationMemberProfileModel.getOrganizationMembers(
                    {
                        organizationUuid,
                        exactMatchFilter,
                        paginateArgs,
                        sort: { sortBy: 'updatedAt', sortDirection: 'asc' },
                    },
                );

            // Get all roles for the organization once
            const { allScimRoles } = await this.getAllRoles(organizationUuid);

            // Map members to SCIM format with their project roles
            const scimUsers = await Promise.all(
                members.map(async (member) => {
                    const userRoles = await this.getUserScimRoles(
                        member,
                        allScimRoles,
                        organizationUuid,
                    );
                    return this.convertLightdashUserToScimUser(
                        member,
                        userRoles,
                    );
                }),
            );

            this.logger.info('SCIM: Successfully listed users', {
                organizationUuid,
                totalResults: pagination?.totalResults ?? 0,
                returnedCount: scimUsers.length,
                startIndex,
                itemsPerPage: pagination?.pageSize ?? 0,
            });

            return {
                schemas: [ScimSchemaType.LIST_RESPONSE],
                totalResults: pagination?.totalResults ?? 0,
                itemsPerPage: pagination?.pageSize ?? 0,
                startIndex,
                Resources: scimUsers,
            };
        } catch (error) {
            this.logger.error(
                `Failed to list SCIM users: ${getErrorMessage(error)}`,
            );
            throw new ScimError({
                detail: 'Failed to list SCIM users',
                status: ScimService.getErrorStatus(error) ?? 400,
            });
        }
    }

    /* To avoid conflicts during SSO login, after user is created or updated
    we delete all openid identities for the user's email and user uuid 
    userUuid is optional since users and logins can't exist during user creation
    */
    private async deleteOpenIdIdentitiesForUser({
        email,
        userUuid,
    }: {
        email: string;
        userUuid?: string;
    }): Promise<void> {
        if (userUuid) {
            const deletedIdentitiesByUserUuid =
                await this.openIdIdentityModel.deleteIdentitiesByUserUuid(
                    userUuid,
                );
            if (deletedIdentitiesByUserUuid > 0) {
                this.logger.info(
                    `SCIM: deleted ${deletedIdentitiesByUserUuid} openid identities for user ${userUuid}`,
                );
            }
        }

        const deletedIdentitiesByEmail =
            await this.openIdIdentityModel.deleteIdentitiesByEmail(email);
        if (deletedIdentitiesByEmail > 0) {
            this.logger.info(
                `SCIM: deleted ${deletedIdentitiesByEmail} openid identities for email ${email}`,
            );
        }
    }

    private async ensureDefaultUserSpacesForUsers({
        userUuids,
        organizationUuid,
    }: {
        userUuids: string[];
        organizationUuid: string;
    }): Promise<void> {
        await Promise.all(
            userUuids.map(async (userUuid) => {
                try {
                    await this.userService.ensureDefaultUserSpacesForUser({
                        userUuid,
                        organizationUuid,
                    });
                } catch (error) {
                    this.logger.error(
                        'SCIM: Failed to ensure default user spaces',
                        {
                            userUuid,
                            organizationUuid,
                            error: getErrorMessage(error),
                        },
                    );
                }
            }),
        );
    }

    // Create a SCIM user
    async createUser({
        account,
        user,
        organizationUuid,
    }: {
        account: Account;
        user: ScimUpsertUser;
        organizationUuid: string;
    }): Promise<ScimUser> {
        this.logger.info('SCIM: Creating user', {
            organizationUuid,
            userName: user.userName,
            firstName: user.name?.givenName,
            lastName: user.name?.familyName,
            active: user.active,
            hasExtensionData: !!user[ScimSchemaType.LIGHTDASH_USER_EXTENSION],
            extensionRole: user[ScimSchemaType.LIGHTDASH_USER_EXTENSION]?.role,
        });
        try {
            const auditedAbility = this.createAuditedAbility(account);
            if (
                auditedAbility.cannot(
                    'create',
                    subject('OrganizationMemberProfile', {
                        organizationUuid,
                        metadata: {
                            userName: user.userName,
                        },
                    }),
                )
            ) {
                throw new ForbiddenError();
            }
            // Validate roles if provided
            const { allScimRoles } = await this.getAllRoles(organizationUuid);
            let dedupedRoles: ScimUserRole[] | undefined;
            if (user.roles !== undefined) {
                const validRoleValues = allScimRoles.map((role) => role.value);
                // Throws error if roles are not valid; returns deduped roles
                dedupedRoles = ScimService.validateRolesArray(
                    user.roles,
                    validRoleValues,
                    {
                        allowMultiple:
                            await this.isMultipleRolesEnabled(organizationUuid),
                    },
                );
            }
            const email = ScimService.getScimUserEmail(user);

            // If a user already exists with this email, decide whether to adopt
            // or reject. Orphan users (verified email but no organization
            // membership, e.g. created by OIDC JIT when auto-join conditions
            // failed) are adopted — mirrors UserService.createPendingUserAndInviteLink.
            // Without this, the AlreadyExistsError thrown below would also leave
            // openid_identity rows wiped (deleteOpenIdIdentitiesForUser is not
            // transactional with userModel.createUser), breaking the user's SSO.
            const userWithEmail = await this.userModel.findUserByEmail(email);
            if (userWithEmail?.organizationUuid) {
                throw new AlreadyExistsError(`Email ${email} already in use`);
            }
            // Anyone can pre-register an email they don't own, so an org-less
            // account with an unverified email is replaced, never adopted.
            const existingUser =
                userWithEmail &&
                (await this.userModel.deleteUnclaimedUser(
                    userWithEmail.userUuid,
                ))
                    ? undefined
                    : userWithEmail;

            let dbUser: LightdashUser;
            if (existingUser) {
                this.logger.info(
                    'SCIM: Adopting orphan user (verified email, no org)',
                    {
                        organizationUuid,
                        userUuid: existingUser.userUuid,
                        email,
                    },
                );
                dbUser = existingUser;
            } else {
                // Delete any existing openid identities for this email to prevent login conflicts
                // This handles the case where a user's email changed via SCIM and an old
                // openid identity record exists pointing to a deactivated account
                await this.deleteOpenIdIdentitiesForUser({ email });

                dbUser = await this.userModel.createUser(
                    {
                        email,
                        firstName: user.name?.givenName || '',
                        lastName: user.name?.familyName || '',
                        password: user.password || '',
                    },
                    user.active,
                );
                emitAuthAuditEvent({
                    actor: createActorFromAccount(account),
                    action: 'user_created',
                    resourceType: 'User',
                    status: 'allowed',
                    organizationUuid,
                    metadata: {
                        email: email.toLowerCase(),
                        basis: 'scim',
                        userUuid: dbUser.userUuid,
                    },
                    context: account.requestContext,
                });
            }
            // Extract role from extension schema if available
            const extensionData = user[ScimSchemaType.LIGHTDASH_USER_EXTENSION];
            let role = OrganizationMemberRole.MEMBER; // Default role

            // If a role is provided in the extension schema, validate and use it
            if (extensionData?.role) {
                // Validate that the role is a valid OrganizationMemberRole
                if (!isOrganizationMemberRole(extensionData.role)) {
                    throw new ParameterError(
                        `Invalid role: ${
                            extensionData.role
                        }. Role must be one of: ${Object.values(
                            OrganizationMemberRole,
                        ).join(', ')}`,
                    );
                }
                role = extensionData.role;
            }

            // Add user to organization
            await this.organizationMemberProfileModel.createOrganizationMembershipByUuid(
                {
                    organizationUuid,
                    userUuid: dbUser.userUuid,
                    role,
                },
            );

            // Add user roles to all projects
            await this.upsertUserRoles({
                organizationUuid,
                userUuid: dbUser.userUuid,
                roles: dedupedRoles,
            });

            if (user.active !== false) {
                await this.ensureDefaultUserSpacesForUsers({
                    userUuids: [dbUser.userUuid],
                    organizationUuid,
                });
            }

            const finalUser = await this.userModel.getUserDetailsByUuid(
                dbUser.userUuid,
            );

            // verify user email on create if coming from scim
            await this.emailModel.verifyUserEmailIfExists(
                dbUser.userUuid,
                email,
            );
            this.logger.info('SCIM: Successfully created user', {
                organizationUuid,
                userUuid: dbUser.userUuid,
                email,
                role,
                isActive: user.active,
            });
            this.analytics.track({
                event: 'user.created',
                anonymousId: LightdashAnalytics.anonymousId,
                properties: {
                    context: 'scim',
                    organizationId: organizationUuid,
                    createdUserId: dbUser.userUuid,
                    userConnectionType: 'password',
                },
            });

            // Get user project roles
            const userRoles = await this.getUserScimRoles(
                finalUser,
                allScimRoles,
                organizationUuid,
            );

            // Construct SCIM-compliant response
            return this.convertLightdashUserToScimUser(finalUser, userRoles);
        } catch (error) {
            if (error instanceof ParameterError) {
                throw new ScimError({
                    detail: error.message,
                    status: 400,
                    scimType: 'invalidValue',
                });
            }
            if (error instanceof AlreadyExistsError) {
                throw new ScimError({
                    detail: error.message,
                    status: 409,
                    scimType: 'uniqueness',
                });
            }
            this.logger.error(
                `Failed to create SCIM user: ${getErrorMessage(error)}`,
            );
            const scimError = new ScimError({
                detail: 'Failed to create SCIM user',
                status: ScimService.getErrorStatus(error) ?? 500,
            });
            Sentry.captureException(scimError);
            throw scimError;
        }
    }

    // Update an existing SCIM user
    async updateUser({
        account,
        user,
        userUuid,
        organizationUuid,
    }: {
        account: Account;
        user: ScimUpsertUser;
        userUuid: string;
        organizationUuid: string;
    }): Promise<ScimUser> {
        this.logger.info('SCIM: Updating user', {
            userUuid,
            organizationUuid,
            userName: user.userName,
            firstName: user.name?.givenName,
            lastName: user.name?.familyName,
            active: user.active,
            roles: user.roles?.map((role) => role.value),
            hasExtensionData: !!user[ScimSchemaType.LIGHTDASH_USER_EXTENSION],
            extensionRole: user[ScimSchemaType.LIGHTDASH_USER_EXTENSION]?.role,
        });
        try {
            const auditedAbility = this.createAuditedAbility(account);
            if (
                auditedAbility.cannot(
                    'update',
                    subject('OrganizationMemberProfile', {
                        organizationUuid,
                        userUuid,
                        metadata: {
                            userUuid,
                        },
                    }),
                )
            ) {
                throw new ForbiddenError();
            }
            // Validate roles if provided
            let dedupedRoles: ScimUserRole[] | undefined;
            if (user.roles !== undefined) {
                const { allScimRoles } =
                    await this.getAllRoles(organizationUuid);
                const validRoleValues = allScimRoles.map((role) => role.value);

                // Throws error if roles are not valid; returns deduped roles
                dedupedRoles = ScimService.validateRolesArray(
                    user.roles,
                    validRoleValues,
                    {
                        allowMultiple: await this.isMultipleRolesEnabled(
                            organizationUuid,
                            userUuid,
                        ),
                    },
                );
            }
            const emailToUpdate = ScimService.getScimUserEmail(user);
            // get existing user (and make sure user is in the organization)
            const dbUser =
                await this.organizationMemberProfileModel.getOrganizationMemberByUuid(
                    organizationUuid,
                    userUuid,
                );
            // Deactivation clears the user's roles. Run the demotion (and its
            // last-admin guard) before touching the user row so a refused
            // deactivation leaves the account fully untouched.
            if (user.active === false && dbUser.isActive) {
                // The model refuses to demote the organization's last active admin.
                await this.rolesModel.setUserOrgAndProjectRoles(
                    organizationUuid,
                    userUuid,
                    OrganizationMemberRole.MEMBER,
                    [],
                    false,
                );
                this.logger.info(
                    'SCIM: Reset organization and project roles for inactive user',
                    {
                        userUuid,
                        organizationUuid,
                    },
                );
            }

            // update user
            const updatedUser = await this.userModel.updateUser(
                dbUser.userUuid,
                dbUser.email,
                {
                    // conditionally update fields
                    firstName: user.name?.givenName || dbUser.firstName,
                    lastName: user.name?.familyName || dbUser.lastName,
                    email: emailToUpdate,
                    isActive: user.active ?? dbUser.isActive,
                },
                true, // automatically verify email
            );
            // Identity providers resend the address on every sync, in any casing
            if (dbUser.email.toLowerCase() !== emailToUpdate.toLowerCase()) {
                emitAuthAuditEvent({
                    actor: createActorFromAccount(account),
                    action: 'email_change',
                    resourceType: 'User',
                    status: 'allowed',
                    organizationUuid,
                    metadata: {
                        email: emailToUpdate.toLowerCase(),
                        previousEmail: dbUser.email.toLowerCase(),
                        userUuid: dbUser.userUuid,
                    },
                    context: account.requestContext,
                });
            }

            // Update user's organization role if provided in the extension schema
            const extensionData = user[ScimSchemaType.LIGHTDASH_USER_EXTENSION];
            const extensionRole = extensionData?.role;
            if (extensionRole) {
                if (!isOrganizationMemberRole(extensionRole)) {
                    throw new ParameterError(
                        `Invalid role: ${extensionRole}. Role must be one of: ${Object.values(
                            OrganizationMemberRole,
                        ).join(', ')}`,
                    );
                }

                if (user.active !== false && extensionRole !== dbUser.role) {
                    await this.organizationMemberProfileModel.updateOrganizationMember(
                        organizationUuid,
                        userUuid,
                        {
                            role: extensionRole,
                        },
                    );
                }
            }

            if (user.active !== false) {
                await this.upsertUserRoles({
                    organizationUuid,
                    userUuid,
                    roles: dedupedRoles,
                });

                await this.ensureDefaultUserSpacesForUsers({
                    userUuids: [userUuid],
                    organizationUuid,
                });
            }

            // If active status changes, either true or false
            // We delete all openid identities for the user's email and user uuid
            // to prevent login conflicts
            if (user.active && user.active !== dbUser.isActive) {
                this.logger.info(
                    `SCIM: Updating active user ${emailToUpdate} to ${user.active}`,
                );
                await this.deleteOpenIdIdentitiesForUser({
                    email: emailToUpdate,
                    userUuid: dbUser.userUuid,
                });
            }

            if (user.active === false) {
                // Remove user from all groups in the organization when deactivated
                try {
                    const groupsCount =
                        await this.groupsModel.removeUserFromAllGroups({
                            organizationUuid,
                            userUuid,
                        });
                    this.logger.info('SCIM: Removed user from all groups', {
                        userUuid,
                        organizationUuid,
                        groupsCount,
                    });
                } catch (e) {
                    this.logger.error(
                        `Failed to remove group memberships for inactive user ${userUuid}: ${getErrorMessage(
                            e,
                        )}`,
                    );
                }
            }

            // Get the updated user with potentially new role
            const finalUser = await this.userModel.getUserDetailsByUuid(
                updatedUser.userUuid,
            );

            this.logger.info('SCIM: Successfully updated user', {
                userUuid,
                organizationUuid,
                emailToUpdate,
                roleChanged: extensionData?.role !== dbUser.role,
                newRole: extensionData?.role,
                previousRole: dbUser.role,
                isActive: finalUser.isActive,
            });

            this.analytics.track({
                event: 'user.updated',
                anonymousId: LightdashAnalytics.anonymousId,
                properties: {
                    ...finalUser,
                    updatedUserId: finalUser.userUuid,
                    organizationId: finalUser.organizationUuid,
                    context: 'scim',
                },
            });

            // Get user project roles
            const { allScimRoles } = await this.getAllRoles(organizationUuid);
            const userRoles = await this.getUserScimRoles(
                finalUser,
                allScimRoles,
                organizationUuid,
            );

            // Construct SCIM-compliant response
            return this.convertLightdashUserToScimUser(finalUser, userRoles);
        } catch (error) {
            if (error instanceof ParameterError) {
                throw new ScimError({
                    detail: error.message,
                    status: 400,
                    scimType: 'invalidValue',
                });
            }
            // e.g. the last-admin guard when demoting/deactivating an admin
            if (error instanceof ForbiddenError) {
                throw new ScimError({
                    detail: error.message,
                    status: 403,
                });
            }
            if (error instanceof NotFoundError) {
                this.logger.warn(
                    'SCIM: user lookup failed — possible IdP cache drift',
                    {
                        userUuid,
                        organizationUuid,
                        operation: 'updateUser',
                    },
                );
                throw new ScimError({
                    detail: `User with UUID ${userUuid} not found`,
                    status: 404,
                    scimType: 'noTarget',
                });
            }
            this.logger.error(
                `Failed to update SCIM user: ${getErrorMessage(error)}`,
            );
            Sentry.captureException(error);
            throw new ScimError({
                detail: 'Failed to update SCIM user',
                status: ScimService.getErrorStatus(error) ?? 500,
            });
        }
    }

    /*
     * Update user organization and project roles
     */
    /**
     * Multi-role SCIM payloads are accepted whenever custom roles are enabled
     * (config or the custom-roles flag). SCIM has no acting user, so resolution
     * is keyed on the organization (org-level override / default); `userUuid`
     * only matters for a per-user override on an existing member.
     */
    private async isMultipleRolesEnabled(
        organizationUuid: string,
        userUuid: string = organizationUuid,
    ): Promise<boolean> {
        if (this.lightdashConfig.customRoles.enabled) {
            return true;
        }
        const flag = await this.commercialFeatureFlagModel.get({
            user: { userUuid, organizationUuid },
            featureFlagId: CommercialFeatureFlags.CustomRoles,
        });
        return flag.enabled;
    }

    private async upsertUserRoles({
        organizationUuid,
        userUuid,
        roles,
    }: {
        organizationUuid: string;
        userUuid: string;
        roles: ScimUser['roles'];
    }) {
        if (roles === undefined || roles.length === 0) {
            return;
        }
        // Group entries into an organization role set and per-project role sets
        const orgRoleIds: string[] = [];
        const projectRoleIds = new Map<string, string[]>();
        for (const role of roles) {
            const { roleUuid, projectUuid } = ScimService.parseRoleId(
                role.value,
            );
            if (projectUuid) {
                if (roleUuid.toLowerCase() === NO_ROLE_KEYWORD) {
                    // Ignore entry in SCIM roles array. This is used to bypass limitation in Okta SCIM API where a role value can't be optionally set.
                } else {
                    projectRoleIds.set(projectUuid, [
                        ...(projectRoleIds.get(projectUuid) ?? []),
                        roleUuid,
                    ]);
                }
            } else {
                orgRoleIds.push(roleUuid);
            }
        }
        if (orgRoleIds.length === 0) {
            throw new ParameterError('Organization role is required');
        }

        const isSingular =
            orgRoleIds.length === 1 &&
            [...projectRoleIds.values()].every((ids) => ids.length === 1);

        // The model refuses to demote the organization's last active admin.
        if (isSingular) {
            // Legacy singular contract: one role per level (extras cleared)
            await this.rolesModel.setUserOrgAndProjectRoles(
                organizationUuid,
                userUuid,
                orgRoleIds[0],
                [...projectRoleIds.entries()].map(
                    ([projectUuid, [roleId]]) => ({ projectUuid, roleId }),
                ),
                true, // prevent deletion of preview projects roles since SCIM doesn't manage those
            );
            return;
        }
        // Role sets: exact-set replacement per level
        await this.rolesModel.setUserOrgAndProjectRoleSets(
            organizationUuid,
            userUuid,
            {
                systemRole: orgRoleIds.find(isOrganizationMemberRole) ?? null,
                customRoleUuids: orgRoleIds.filter(
                    (id) => !isOrganizationMemberRole(id),
                ),
            },
            [...projectRoleIds.entries()].map(([projectUuid, ids]) => ({
                projectUuid,
                roleSet: {
                    systemRole: ids.find(isSystemRole) ?? null,
                    customRoleUuids: ids.filter((id) => !isSystemRole(id)),
                },
            })),
            true, // prevent deletion of preview projects roles since SCIM doesn't manage those
        );
    }

    async patchUser({
        account,
        userUuid,
        organizationUuid,
        patchOp,
    }: {
        account: Account;
        userUuid: string;
        organizationUuid: string;
        patchOp: ScimPatch;
    }): Promise<ScimUser> {
        this.logger.info('SCIM: Patching user', {
            userUuid,
            organizationUuid,
            operationsCount: patchOp.Operations.length,
            operations: patchOp.Operations.map((op) => ({
                op: op.op,
                path: op.path,
                hasValue: !!op.value,
            })),
        });
        try {
            const auditedAbility = this.createAuditedAbility(account);
            if (
                auditedAbility.cannot(
                    'update',
                    subject('OrganizationMemberProfile', {
                        organizationUuid,
                        userUuid,
                        metadata: {
                            userUuid,
                        },
                    }),
                )
            ) {
                throw new ForbiddenError();
            }
            // get existing user (and make sure user is in the organization)
            const dbUser =
                await this.organizationMemberProfileModel.getOrganizationMemberByUuid(
                    organizationUuid,
                    userUuid,
                );
            // Get user project roles
            const { allScimRoles } = await this.getAllRoles(organizationUuid);
            const userRoles = await this.getUserScimRoles(
                dbUser,
                allScimRoles,
                organizationUuid,
            );

            // construct SCIM user object
            const scimDbUser = this.convertLightdashUserToScimUser(
                dbUser,
                userRoles,
            );
            // use lib to construct patched user object
            const patchedDbUserObj = scimPatch(
                scimDbUser as PatchLibScimResource,
                patchOp.Operations.map((operation) =>
                    operation.path === undefined
                        ? operation
                        : {
                              ...operation,
                              path: normalizeScimPatchPath(operation.path),
                          },
                ),
            );
            this.logger.info('SCIM: Applied patch operations to user', {
                userUuid,
                organizationUuid,
                patchedFields: Object.keys(patchedDbUserObj),
            });
            // apply updates to user
            const patchedUser = await this.updateUser({
                account,
                user: patchedDbUserObj as ScimUpsertUser,
                userUuid,
                organizationUuid,
            });
            return patchedUser;
        } catch (error) {
            if (error instanceof Error) {
                // scim-patch throws several InvalidScimPatch subclasses (bad path, forbidden key, ...)
                if (
                    error instanceof ParameterError ||
                    error instanceof InvalidScimPatch
                ) {
                    throw new ScimError({
                        detail: error.message,
                        status: 400,
                        scimType: 'invalidValue',
                    });
                }
                switch (error.constructor) {
                    case NotFoundError:
                        this.logger.warn(
                            'SCIM: user lookup failed — possible IdP cache drift',
                            {
                                userUuid,
                                organizationUuid,
                                operation: 'patchUser',
                            },
                        );
                        throw new ScimError({
                            detail: `User with UUID ${userUuid} not found`,
                            status: 404,
                            scimType: 'noTarget',
                        });
                    case ScimError:
                        throw error; // pass through scim errors (from this.updateUser)
                    default:
                        this.logger.error(
                            `Failed to patch SCIM user: ${getErrorMessage(
                                error,
                            )}`,
                        );
                        const scimError = new ScimError({
                            detail: 'Failed to patch SCIM user',
                            status: ScimService.getErrorStatus(error) ?? 500,
                        });
                        Sentry.captureException(scimError);
                        throw scimError;
                }
            }
            throw new ScimError({
                detail: 'Failed to patch SCIM user: unknown error',
                status: ScimService.getErrorStatus(error) ?? 500,
            });
        }
    }

    // Delete a SCIM user by ID
    async deleteUser({
        account,
        userUuid,
        organizationUuid,
    }: {
        account: Account;
        userUuid: string;
        organizationUuid: string;
    }): Promise<void> {
        this.logger.info('SCIM: Deleting user', {
            userUuid,
            organizationUuid,
        });
        try {
            const auditedAbility = this.createAuditedAbility(account);
            if (
                auditedAbility.cannot(
                    'delete',
                    subject('OrganizationMemberProfile', {
                        organizationUuid,
                        userUuid,
                        metadata: {
                            userUuid,
                        },
                    }),
                )
            ) {
                throw new ForbiddenError();
            }
            // get existing user (and make sure user is in the organization)
            const dbUser =
                await this.organizationMemberProfileModel.getOrganizationMemberByUuid(
                    organizationUuid,
                    userUuid,
                );

            // Check if user is the last admin in the organization
            const [admin, ...remainingAdmins] =
                await this.organizationMemberProfileModel.getOrganizationAdmins(
                    organizationUuid,
                );
            if (remainingAdmins.length === 0 && admin.userUuid === userUuid) {
                this.logger.info(
                    'SCIM: Cannot delete user - last admin in organization',
                    {
                        userUuid,
                        organizationUuid,
                        email: dbUser.email,
                    },
                );
                throw new ParameterError(
                    'Organization must have at least one admin',
                );
            }

            const userToDelete = await this.userModel.getUserDetailsByUuid(
                dbUser.userUuid,
            );

            await this.userModel.delete(dbUser.userUuid);

            this.logger.info('SCIM: Successfully deleted user', {
                userUuid,
                organizationUuid,
                email: dbUser.email,
                role: dbUser.role,
            });

            this.analytics.track({
                event: 'user.deleted',
                anonymousId: LightdashAnalytics.anonymousId,
                properties: {
                    context: 'scim',
                    firstName: dbUser.firstName,
                    lastName: dbUser.lastName,
                    email: dbUser.email,
                    organizationId: dbUser.organizationUuid,
                    deletedUserId: dbUser.userUuid,
                    isTrackingAnonymized: userToDelete.isTrackingAnonymized,
                },
            });
            return undefined;
        } catch (error) {
            if (error instanceof ParameterError) {
                throw new ScimError({
                    detail: error.message,
                    status: 400,
                    scimType: 'invalidValue',
                });
            }
            if (error instanceof NotFoundError) {
                this.logger.warn(
                    'SCIM: user lookup failed — possible IdP cache drift',
                    {
                        userUuid,
                        organizationUuid,
                        operation: 'deleteUser',
                    },
                );
                throw new ScimError({
                    detail: `User with UUID ${userUuid} not found`,
                    status: 404,
                    scimType: 'noTarget',
                });
            }
            this.logger.error(
                `Failed to delete SCIM user: ${getErrorMessage(error)}`,
            );
            const scimError = new ScimError({
                detail: 'Failed to delete SCIM user',
                status: ScimService.getErrorStatus(error) ?? 500,
            });
            Sentry.captureException(scimError);
            throw scimError;
        }
    }

    async getGroup(
        account: Account,
        organizationUuid: string,
        groupUuid: string,
    ): Promise<ScimGroup> {
        this.logger.info('SCIM: Getting group', {
            groupUuid,
            organizationUuid,
        });
        try {
            const auditedAbility = this.createAuditedAbility(account);
            if (
                auditedAbility.cannot(
                    'view',
                    subject('Group', {
                        organizationUuid,
                        metadata: {
                            groupUuid,
                        },
                    }),
                )
            ) {
                throw new ForbiddenError();
            }
            const group = await this.groupsModel.getGroupWithMembers(groupUuid);
            if (group.organizationUuid !== organizationUuid) {
                this.logger.info('SCIM: Group not found in organization', {
                    groupUuid,
                    organizationUuid,
                    groupOrgUuid: group.organizationUuid,
                });
                throw new ScimError({
                    detail: `Group with UUID ${groupUuid} not found`,
                    status: 404,
                    scimType: 'noTarget',
                });
            }
            this.logger.info('SCIM: Successfully retrieved group', {
                groupUuid,
                organizationUuid,
                groupName: group.name,
                memberCount: group.members.length,
            });
            return this.convertLightdashGroupToScimGroup(group);
        } catch (error) {
            if (error instanceof ScimError) {
                throw error;
            }
            if (error instanceof NotFoundError) {
                throw new ScimError({
                    detail: `Group with UUID ${groupUuid} not found`,
                    status: 404,
                    scimType: 'noTarget',
                });
            }
            this.logger.error(
                `Failed to retrieve SCIM group: ${getErrorMessage(error)}`,
            );
            const scimError = new ScimError({
                detail: getErrorMessage(error),
                status: ScimService.getErrorStatus(error) ?? 500,
            });
            Sentry.captureException(scimError);
            throw scimError;
        }
    }

    async listGroups({
        account,
        organizationUuid,
        startIndex = 1,
        itemsPerPage = 100,
        filter,
    }: {
        account: Account;
        organizationUuid: string;
        startIndex?: number;
        itemsPerPage?: number;
        filter?: string;
    }): Promise<ScimListResponse<ScimGroup>> {
        this.logger.info('SCIM: Listing groups', {
            organizationUuid,
            startIndex,
            itemsPerPage,
            filter,
        });
        try {
            const auditedAbility = this.createAuditedAbility(account);
            if (
                auditedAbility.cannot(
                    'view',
                    subject('Group', { organizationUuid }),
                )
            ) {
                throw new ForbiddenError();
            }
            const parsedFilter = filter ? parse(filter) : null;
            this.logger.info('SCIM: Parsed group filter', { parsedFilter });

            const exactMatchFilterName =
                parsedFilter?.op === 'eq' &&
                parsedFilter?.attrPath === 'displayName'
                    ? `${parsedFilter.compValue}`
                    : undefined;

            const paginateArgs = ScimService.convertScimToKnexPagination(
                startIndex,
                itemsPerPage,
            );

            // Get filtered groups from the database
            const { pagination, data: groups } = await this.groupsModel.find(
                {
                    organizationUuid,
                    name: exactMatchFilterName,
                },
                paginateArgs,
            );

            // fetch members for each group
            const { data: groupMembers } =
                await this.groupsModel.findGroupMembers({
                    organizationUuid,
                    groupUuids: groups.map((group) => group.uuid),
                });
            const groupMembersMap = groupBy(groupMembers, 'groupUuid');

            // Map groups to SCIM format
            const scimGroups = groups.map((group) =>
                this.convertLightdashGroupToScimGroup({
                    ...group,
                    members: groupMembersMap[group.uuid] || [],
                    memberUuids: (groupMembersMap[group.uuid] || []).map(
                        (member) => member.userUuid,
                    ),
                }),
            );

            this.logger.info('SCIM: Successfully listed groups', {
                organizationUuid,
                totalResults: pagination?.totalResults ?? 0,
                returnedCount: scimGroups.length,
                startIndex,
                itemsPerPage: pagination?.pageSize ?? 0,
            });

            return {
                schemas: [ScimSchemaType.LIST_RESPONSE],
                totalResults: pagination?.totalResults ?? 0,
                itemsPerPage: pagination?.pageSize ?? 0,
                startIndex,
                Resources: scimGroups,
            };
        } catch (error) {
            this.logger.error(
                `Failed to retrieve SCIM groups: ${getErrorMessage(error)}`,
            );
            const scimError = new ScimError({
                detail: getErrorMessage(error),
                status: ScimService.getErrorStatus(error) ?? 500,
            });
            Sentry.captureException(scimError);
            throw scimError;
        }
    }

    async createGroup(
        account: Account,
        organizationUuid: string,
        groupToCreate: ScimCreateGroupRequest,
    ): Promise<ScimGroup> {
        this.logger.info('SCIM: Creating group', {
            organizationUuid,
            displayName: groupToCreate.displayName,
            memberCount: groupToCreate.members?.length || 0,
            memberUuids: groupToCreate.members?.map((m) => m.value) || [],
        });
        try {
            const auditedAbility = this.createAuditedAbility(account);
            if (
                auditedAbility.cannot(
                    'create',
                    subject('Group', {
                        organizationUuid,
                        metadata: {
                            groupName: groupToCreate.displayName,
                        },
                    }),
                )
            ) {
                throw new ForbiddenError();
            }
            if (!groupToCreate.displayName) {
                throw new ScimError({
                    detail: 'displayName is required',
                    status: 400,
                    scimType: 'invalidValue',
                });
            }
            if (!groupToCreate.schemas.includes(ScimSchemaType.GROUP)) {
                throw new ScimError({
                    detail: `schemas must include ${ScimSchemaType.GROUP}`,
                    status: 400,
                    scimType: 'invalidValue',
                });
            }
            const { data: matchesByName } = await this.groupsModel.find({
                organizationUuid,
                name: groupToCreate.displayName,
            });

            if (matchesByName.length > 0) {
                this.logger.info('SCIM: Group name already exists', {
                    organizationUuid,
                    displayName: groupToCreate.displayName,
                    existingGroups: matchesByName.map((g) => ({
                        uuid: g.uuid,
                        name: g.name,
                    })),
                });
                throw new ScimError({
                    detail: 'Group with this name already exists',
                    status: 409,
                    scimType: 'uniqueness',
                });
            }

            const group = await this.groupsModel.createGroup({
                organizationUuid,
                createdByUserUuid: null,
                allowServiceAccounts: false,
                createGroup: {
                    name: groupToCreate.displayName,
                    ...(groupToCreate.members !== undefined
                        ? {
                              members: groupToCreate.members.map((member) => ({
                                  userUuid: member.value,
                              })),
                          }
                        : {}),
                },
            });

            await this.ensureDefaultUserSpacesForUsers({
                userUuids: group.memberUuids,
                organizationUuid,
            });

            this.logger.info('SCIM: Successfully created group', {
                organizationUuid,
                groupUuid: group.uuid,
                groupName: group.name,
                memberCount: group.memberUuids.length,
            });

            this.analytics.track({
                event: 'group.created',
                anonymousId: LightdashAnalytics.anonymousId,
                properties: {
                    organizationId: group.organizationUuid,
                    groupId: group.uuid,
                    name: group.name,
                    countUsersInGroup: group.memberUuids.length,
                    viaSso: false,
                    context: 'scim',
                },
            });
            return this.convertLightdashGroupToScimGroup(group);
        } catch (error) {
            if (error instanceof ScimError) {
                throw error;
            }
            this.logger.error(
                `Failed to replace SCIM group: ${getErrorMessage(error)}`,
            );
            const scimError = new ScimError({
                detail: getErrorMessage(error),
                status: ScimService.getErrorStatus(error) ?? 500,
            });
            Sentry.captureException(scimError);
            throw scimError;
        }
    }

    async replaceGroup(
        account: Account,
        organizationUuid: string,
        groupUuid: string,
        groupToUpdate: ScimUpsertGroup,
    ): Promise<ScimGroup> {
        await assertHumanAgentPolicyMutation({
            organizationUuid: account.organization.organizationUuid,
            ability: account.user.ability,
            oauth: account.authentication.type === 'oauth',
            database: this.groupsModel.database,
            featureFlagModel: this.commercialFeatureFlagModel,
        });
        this.logger.info('SCIM: Replacing group', {
            organizationUuid,
            groupUuid,
            displayName: groupToUpdate.displayName,
            memberCount: groupToUpdate.members?.length || 0,
            memberUuids: groupToUpdate.members?.map((m) => m.value) || [],
        });
        try {
            const auditedAbility = this.createAuditedAbility(account);
            if (
                auditedAbility.cannot(
                    'update',
                    subject('Group', {
                        organizationUuid,
                        metadata: {
                            groupUuid,
                        },
                    }),
                )
            ) {
                throw new ForbiddenError();
            }
            if (!groupToUpdate.displayName) {
                throw new ScimError({
                    detail: 'displayName is required',
                    status: 400,
                    scimType: 'invalidValue',
                });
            }

            const group = await this.groupsModel.getGroup(groupUuid);
            if (group.organizationUuid !== organizationUuid) {
                this.logger.info(
                    'SCIM: Group not found in organization for replace',
                    {
                        groupUuid,
                        organizationUuid,
                        groupOrgUuid: group.organizationUuid,
                    },
                );
                throw new ScimError({
                    detail: `Group with UUID ${groupUuid} not found`,
                    status: 404,
                    scimType: 'noTarget',
                });
            }

            const { data: matchesByName } = await this.groupsModel.find({
                organizationUuid,
                name: groupToUpdate.displayName,
            });

            // Check for name uniqueness, but exclude the current group from the check
            const conflictingGroups = matchesByName.filter(
                (match) => match.uuid !== groupUuid,
            );
            if (conflictingGroups.length > 0) {
                this.logger.info('SCIM: Group name conflict on replace', {
                    organizationUuid,
                    groupUuid,
                    displayName: groupToUpdate.displayName,
                    conflictingGroups: conflictingGroups.map((g) => ({
                        uuid: g.uuid,
                        name: g.name,
                    })),
                });
                throw new ScimError({
                    detail: 'Group with this name already exists',
                    status: 409,
                    scimType: 'uniqueness',
                });
            }

            const { before: previousGroup, after: updatedGroup } =
                await this.groupsModel.updateGroup({
                    updatedByUserUuid: null,
                    groupUuid,
                    allowServiceAccounts: false,
                    buildUpdate: (currentGroup) => ({
                        name: groupToUpdate.displayName,
                        ...(groupToUpdate.members !== undefined
                            ? {
                                  members: ScimService.toMembersUpdate(
                                      currentGroup,
                                      groupToUpdate.members,
                                  ),
                              }
                            : {}),
                    }),
                });

            recordGroupMembershipChange(account, organizationUuid, groupUuid, {
                operation: 'replace',
                memberUuids: updatedGroup.memberUuids,
            });

            const previousMemberUuids = new Set(previousGroup.memberUuids);
            const addedMemberUuids = updatedGroup.memberUuids.filter(
                (userUuid) => !previousMemberUuids.has(userUuid),
            );
            if (addedMemberUuids.length > 0) {
                await this.ensureDefaultUserSpacesForUsers({
                    userUuids: addedMemberUuids,
                    organizationUuid,
                });
            }

            this.logger.info('SCIM: Successfully replaced group', {
                organizationUuid,
                groupUuid,
                oldName: previousGroup.name,
                newName: updatedGroup.name,
                oldMemberCount: previousGroup.memberUuids.length,
                newMemberCount: updatedGroup.memberUuids.length,
            });

            this.analytics.track({
                event: 'group.updated',
                anonymousId: LightdashAnalytics.anonymousId,
                properties: {
                    organizationId: previousGroup.organizationUuid,
                    groupId: previousGroup.uuid,
                    name: previousGroup.name,
                    countUsersInGroup: previousGroup.memberUuids.length,
                    viaSso: false,
                    context: 'scim',
                },
            });
            return this.convertLightdashGroupToScimGroup(updatedGroup);
        } catch (error) {
            if (error instanceof ScimError) {
                throw error;
            }
            if (error instanceof NotFoundError) {
                throw new ScimError({
                    detail: `Group with UUID ${groupUuid} not found`,
                    status: 404,
                    scimType: 'noTarget',
                });
            }
            this.logger.error(
                `Failed to replace SCIM group: ${getErrorMessage(error)}`,
            );
            const scimError = new ScimError({
                detail: getErrorMessage(error),
                status: ScimService.getErrorStatus(error) ?? 500,
            });
            Sentry.captureException(scimError);
            throw scimError;
        }
    }

    async updateGroup(
        account: Account,
        organizationUuid: string,
        groupUuid: string,
        patchOp: ScimPatch,
    ): Promise<ScimGroup> {
        await assertHumanAgentPolicyMutation({
            organizationUuid: account.organization.organizationUuid,
            ability: account.user.ability,
            oauth: account.authentication.type === 'oauth',
            database: this.groupsModel.database,
            featureFlagModel: this.commercialFeatureFlagModel,
        });
        this.logger.info('SCIM: Updating group with patch', {
            organizationUuid,
            groupUuid,
            operationsCount: patchOp.Operations.length,
            operations: patchOp.Operations.map((op) => ({
                op: op.op,
                path: op.path,
                hasValue: !!op.value,
            })),
        });
        try {
            const auditedAbility = this.createAuditedAbility(account);
            if (
                auditedAbility.cannot(
                    'update',
                    subject('Group', {
                        organizationUuid,
                        metadata: {
                            groupUuid,
                        },
                    }),
                )
            ) {
                throw new ForbiddenError();
            }
            const group = await this.groupsModel.getGroup(groupUuid);
            if (group.organizationUuid !== organizationUuid) {
                this.logger.info(
                    'SCIM: Group not found in organization for patch',
                    {
                        groupUuid,
                        organizationUuid,
                        groupOrgUuid: group.organizationUuid,
                    },
                );
                throw new ScimError({
                    detail: `Group with UUID ${groupUuid} not found`,
                    status: 404,
                    scimType: 'noTarget',
                });
            }
            // Patch the group as it is under the row lock, so parallel PATCHes don't overwrite each other
            const { before: existingGroup, after: updatedGroup } =
                await this.groupsModel.updateGroup({
                    updatedByUserUuid: null,
                    groupUuid,
                    allowServiceAccounts: false,
                    buildUpdate: (currentGroup) => {
                        const patchedScimGroup = applyGroupPatch(
                            this.convertLightdashGroupToScimGroup(currentGroup),
                            patchOp.Operations,
                        );
                        this.logger.info(
                            'SCIM: Applied patch operations to group',
                            {
                                organizationUuid,
                                groupUuid,
                                oldName: currentGroup.name,
                                newName: patchedScimGroup.displayName,
                                oldMemberCount: currentGroup.memberUuids.length,
                                newMemberCount: (patchedScimGroup.members ?? [])
                                    .length,
                            },
                        );
                        if (!patchedScimGroup.displayName) {
                            throw new ScimError({
                                detail: 'displayName is required',
                                status: 400,
                                scimType: 'invalidValue',
                            });
                        }
                        return {
                            name: patchedScimGroup.displayName,
                            ...(patchedScimGroup.members !== undefined
                                ? {
                                      members: ScimService.toMembersUpdate(
                                          currentGroup,
                                          patchedScimGroup.members,
                                      ),
                                  }
                                : {}),
                        };
                    },
                });

            recordGroupMembershipChange(account, organizationUuid, groupUuid, {
                operation: 'replace',
                memberUuids: updatedGroup.memberUuids,
            });

            const previousMemberUuids = new Set(existingGroup.memberUuids);
            const addedMemberUuids = updatedGroup.memberUuids.filter(
                (userUuid) => !previousMemberUuids.has(userUuid),
            );
            if (addedMemberUuids.length > 0) {
                await this.ensureDefaultUserSpacesForUsers({
                    userUuids: addedMemberUuids,
                    organizationUuid,
                });
            }

            this.logger.info('SCIM: Successfully updated group', {
                organizationUuid,
                groupUuid,
                finalName: updatedGroup.name,
                finalMemberCount: updatedGroup.memberUuids.length,
            });

            this.analytics.track({
                event: 'group.updated',
                anonymousId: LightdashAnalytics.anonymousId,
                properties: {
                    organizationId: updatedGroup.organizationUuid,
                    groupId: updatedGroup.uuid,
                    name: updatedGroup.name,
                    countUsersInGroup: updatedGroup.memberUuids.length,
                    viaSso: false,
                    context: 'scim',
                },
            });
            return this.convertLightdashGroupToScimGroup(updatedGroup);
        } catch (error) {
            if (error instanceof ScimError) {
                this.logger.error('SCIM: Group patch failed with SCIM error', {
                    organizationUuid,
                    groupUuid,
                    detail: error.message,
                    status: error.status,
                    scimType: error.scimType,
                });
                throw error;
            }
            if (
                error instanceof ParameterError ||
                error instanceof InvalidScimPatch
            ) {
                this.logger.error('SCIM: Invalid group patch request', {
                    organizationUuid,
                    groupUuid,
                    detail: error.message,
                });
                throw new ScimError({
                    detail: error.message,
                    status: 400,
                    scimType: 'invalidValue',
                });
            }
            if (error instanceof NotFoundError) {
                this.logger.error(
                    'SCIM: Group not found while patching group',
                    {
                        organizationUuid,
                        groupUuid,
                        detail: error.message,
                    },
                );
                throw new ScimError({
                    detail: `Group with UUID ${groupUuid} not found`,
                    status: 404,
                    scimType: 'noTarget',
                });
            }
            if (error instanceof AlreadyExistsError) {
                this.logger.error(
                    'SCIM: Group patch conflicts with existing group',
                    {
                        organizationUuid,
                        groupUuid,
                        detail: error.message,
                    },
                );
                throw new ScimError({
                    detail: error.message,
                    status: 409,
                    scimType: 'uniqueness',
                });
            }

            this.logger.error(
                `Failed to patch SCIM group: ${getErrorMessage(error)}`,
            );
            const scimError = new ScimError({
                detail: 'Failed to patch SCIM group',
                status: ScimService.getErrorStatus(error) ?? 500,
            });
            Sentry.captureException(scimError);
            throw scimError;
        }
    }

    async deleteGroup(
        account: Account,
        organizationUuid: string,
        groupUuid: string,
    ): Promise<void> {
        await assertHumanAgentPolicyMutation({
            organizationUuid: account.organization.organizationUuid,
            ability: account.user.ability,
            oauth: account.authentication.type === 'oauth',
            database: this.groupsModel.database,
            featureFlagModel: this.commercialFeatureFlagModel,
        });
        this.logger.info('SCIM: Deleting group', {
            organizationUuid,
            groupUuid,
        });
        try {
            const auditedAbility = this.createAuditedAbility(account);
            if (
                auditedAbility.cannot(
                    'delete',
                    subject('Group', {
                        organizationUuid,
                        metadata: {
                            groupUuid,
                        },
                    }),
                )
            ) {
                throw new ForbiddenError();
            }
            const group = await this.groupsModel.getGroup(groupUuid);
            if (group.organizationUuid !== organizationUuid) {
                this.logger.info(
                    'SCIM: Group not found in organization for delete',
                    {
                        groupUuid,
                        organizationUuid,
                        groupOrgUuid: group.organizationUuid,
                    },
                );
                throw new ScimError({
                    detail: `Group with UUID ${groupUuid} not found`,
                    status: 404,
                    scimType: 'noTarget',
                });
            }

            await this.groupsModel.deleteGroup(groupUuid);
            recordGroupMembershipChange(account, organizationUuid, groupUuid, {
                operation: 'delete',
                memberUuids: null,
            });
            this.logger.info('SCIM: Successfully deleted group', {
                organizationUuid,
                groupUuid,
                groupName: group.name,
            });
            this.analytics.track({
                event: 'group.deleted',
                anonymousId: LightdashAnalytics.anonymousId,
                properties: {
                    organizationId: group.organizationUuid,
                    groupId: group.uuid,
                    context: 'scim',
                },
            });
        } catch (error) {
            if (error instanceof ScimError) {
                throw error;
            }
            if (error instanceof NotFoundError) {
                throw new ScimError({
                    detail: `Group with UUID ${groupUuid} not found`,
                    status: 404,
                    scimType: 'noTarget',
                });
            }
            this.logger.error(
                `Failed to delete SCIM group: ${getErrorMessage(error)}`,
            );
            const scimError = new ScimError({
                detail: getErrorMessage(error),
                status: ScimService.getErrorStatus(error) ?? 500,
            });
            Sentry.captureException(scimError);
            throw scimError;
        }
    }

    static generateRoleId({
        roleUuid,
        projectUuid,
    }: {
        roleUuid: string;
        projectUuid?: string;
    }): string {
        return projectUuid ? `${projectUuid}:${roleUuid}` : roleUuid;
    }

    static parseRoleId(roleId: string): {
        roleUuid: string;
        projectUuid?: string;
    } {
        if (!roleId.includes(':')) {
            return {
                roleUuid: roleId,
                projectUuid: undefined,
            };
        }

        const colonIndex = roleId.indexOf(':');
        const projectUuid = roleId.substring(0, colonIndex);
        const roleUuid = roleId.substring(colonIndex + 1);

        return {
            roleUuid,
            projectUuid,
        };
    }

    static validateRolesArray(
        roles: ScimUserRole[],
        validRoleValues: string[],
        { allowMultiple = false }: { allowMultiple?: boolean } = {},
    ): ScimUserRole[] {
        // For backwards compatibility, when array is empty, skip validation and let caller skip updates
        if (roles.length === 0) {
            return roles;
        }

        // Check for invalid role values
        const invalidRoles = roles
            .map((role) => role.value)
            .filter((roleValue) => {
                const { projectUuid, roleUuid } =
                    ScimService.parseRoleId(roleValue);
                const isProjectNoRole =
                    Boolean(projectUuid) &&
                    roleUuid.toLowerCase() === NO_ROLE_KEYWORD;

                return !validRoleValues.includes(roleValue) && !isProjectNoRole;
            });

        if (invalidRoles.length > 0) {
            throw new ParameterError(
                `Invalid role values: ${invalidRoles.join(', ')}`,
            );
        }

        // Dedupe roles by value. Entra "Update changed user" jobs sometimes emit
        // a PATCH `Add` for `roles` on top of a user's existing role; without
        // this, identical duplicates would trip "found 2" / "duplicate project"
        // errors. Conflicting org roles or conflicting per-project roles still
        // throw below.
        const dedupedRoles = roles.filter(
            (role, index, arr) =>
                arr.findIndex((r) => r.value === role.value) === index,
        );

        // Parse roles and categorize them
        const parsedRoles = dedupedRoles.map((role) => ({
            ...role,
            parsed: ScimService.parseRoleId(role.value),
        }));

        const orgRoles = parsedRoles.filter((role) => !role.parsed.projectUuid);
        const projectRoles = parsedRoles.filter(
            (role) => role.parsed.projectUuid,
        );

        if (!allowMultiple) {
            // Legacy contract: exactly one organization role, one role per project
            if (orgRoles.length !== 1) {
                throw new ParameterError(
                    `Roles array must contain exactly one organization role, found ${orgRoles.length}`,
                );
            }
            const projectUuids = projectRoles.map(
                (role) => role.parsed.projectUuid,
            );
            const uniqueProjectUuids = new Set(projectUuids);
            if (projectUuids.length !== uniqueProjectUuids.size) {
                const duplicates = projectUuids.filter(
                    (uuid, index) => projectUuids.indexOf(uuid) !== index,
                );
                throw new ParameterError(
                    `Roles array can only contain one role per project. Duplicate project UUIDs: ${[
                        ...new Set(duplicates),
                    ].join(', ')}`,
                );
            }
            return dedupedRoles;
        }

        // Role sets: at least one organization entry, at most one system role per level
        if (orgRoles.length === 0) {
            throw new ParameterError(
                'Roles array must contain at least one organization role',
            );
        }
        const systemOrgRoles = orgRoles.filter((role) =>
            isOrganizationMemberRole(role.parsed.roleUuid),
        );
        if (systemOrgRoles.length > 1) {
            throw new ParameterError(
                'Roles array can only contain one system organization role',
            );
        }
        const systemProjectRolesByProject = projectRoles
            .filter((role) => isSystemRole(role.parsed.roleUuid))
            .reduce<Record<string, number>>((acc, role) => {
                const key = role.parsed.projectUuid as string;
                acc[key] = (acc[key] ?? 0) + 1;
                return acc;
            }, {});
        const projectsWithManySystemRoles = Object.entries(
            systemProjectRolesByProject,
        )
            .filter(([, count]) => count > 1)
            .map(([projectUuid]) => projectUuid);
        if (projectsWithManySystemRoles.length > 0) {
            throw new ParameterError(
                `Roles array can only contain one system role per project. Project UUIDs: ${projectsWithManySystemRoles.join(', ')}`,
            );
        }

        return dedupedRoles;
    }

    private convertLightdashRoleToScimRole(
        role: Pick<Role, 'roleUuid' | 'name' | 'createdAt' | 'updatedAt'>,
        project?: { projectUuid: string; name: string },
    ): ScimRole {
        const id = ScimService.generateRoleId({
            roleUuid: role.roleUuid,
            projectUuid: project?.projectUuid,
        });
        const display = project ? `${project.name} - ${role.name}` : role.name;
        const type = project ? `Project - ${project.name}` : 'Organization';

        return {
            schemas: [ScimSchemaType.ROLE],
            id,
            value: id,
            display,
            type,
            supported: true,
            meta: {
                resourceType: 'Role',
                created: role.createdAt || undefined,
                lastModified: role.updatedAt || undefined,
                location: new URL(
                    `/api/v1/scim/v2/Roles/${id}`,
                    this.lightdashConfig.siteUrl,
                ).href,
            },
        };
    }

    private async getAllRoles(organizationUuid: string) {
        const allScimRoles: ScimRole[] = [];

        // Get system roles
        const systemRoles = getSystemRoles();

        // Get custom roles for organization
        const customRoles = await this.rolesModel.getRolesByOrganizationUuid(
            organizationUuid,
            'user',
        );
        const organizationCustomRoles = customRoles.filter(
            (role) => role.level === 'organization',
        );
        const projectCustomRoles = customRoles.filter(
            (role) => role.level === 'project',
        );

        // Get all projects for the organization, ignoring preview projects
        const allProjects = await wrapSentryTransaction(
            'ScimService.getAllRoles.getAllByOrganizationUuid',
            { organizationUuid },
            async () =>
                this.projectModel.getAllByOrganizationUuid(organizationUuid),
        );
        const nonPreviewProjects = allProjects.filter(
            (project) => project.type !== ProjectType.PREVIEW,
        );

        // Add organization-level system roles
        Object.values(OrganizationMemberRole).forEach((orgRole) => {
            allScimRoles.push(
                this.convertLightdashRoleToScimRole({
                    roleUuid: orgRole,
                    name: OrganizationMemberRoleLabels[orgRole],
                    createdAt: null,
                    updatedAt: null,
                }),
            );
        });
        organizationCustomRoles.forEach((role) => {
            allScimRoles.push(this.convertLightdashRoleToScimRole(role));
        });

        // For each project, add system roles and custom roles
        nonPreviewProjects.forEach((project) => {
            // Add project-level system roles
            systemRoles.forEach((role) => {
                allScimRoles.push(
                    this.convertLightdashRoleToScimRole(role, {
                        projectUuid: project.projectUuid,
                        name: project.name,
                    }),
                );
            });

            // Add project-level custom roles
            projectCustomRoles.forEach((role) => {
                allScimRoles.push(
                    this.convertLightdashRoleToScimRole(role, {
                        projectUuid: project.projectUuid,
                        name: project.name,
                    }),
                );
            });
        });
        return {
            allScimRoles,
            projectsCount: nonPreviewProjects.length,
            systemRolesCount: systemRoles.length,
            customRolesCount: customRoles.length,
        };
    }

    private async getUserScimRoles(
        user: Pick<LightdashUser, 'userUuid' | 'role' | 'roleUuid'> & {
            hasMultipleRoles?: boolean;
        },
        availableScimRoles: ScimRole[],
        organizationUuid: string,
    ): Promise<ScimUserRole[]> {
        try {
            const allRoles: ScimUserRole[] = [];
            const organizationRoleId = user.roleUuid ?? user.role;

            // Add organization role if present (the primary slot)
            if (organizationRoleId) {
                const scimRole = availableScimRoles.find(
                    (role) => role.value === organizationRoleId,
                );
                if (scimRole) {
                    allRoles.push({
                        value: scimRole.value,
                        display: scimRole.display,
                        type: scimRole.type,
                        primary: true,
                    });
                }
            }

            // Extra organization custom roles (role sets) — never collapsed.
            // Profiles carry `hasMultipleRoles`, so most users skip the lookup.
            const orgRoleSet =
                user.hasMultipleRoles === false
                    ? { customRoleUuids: [] as string[] }
                    : await this.rolesModel.getOrganizationUserRoleSet(
                          organizationUuid,
                          user.userUuid,
                      );
            orgRoleSet.customRoleUuids
                .filter((roleUuid) => roleUuid !== user.roleUuid)
                .forEach((roleUuid) => {
                    const scimRole = availableScimRoles.find(
                        (role) => role.value === roleUuid,
                    );
                    if (scimRole) {
                        allRoles.push({
                            value: scimRole.value,
                            display: scimRole.display,
                            type: scimRole.type,
                            primary: false,
                        });
                    }
                });

            // Get user's project roles (slot + extra custom roles per project)
            const userProjectRoles = await this.userModel.getUserProjectRoles(
                user.userUuid,
            );

            const userScimRoleIds = userProjectRoles.flatMap((role) => [
                ScimService.generateRoleId({
                    roleUuid: role.roleUuid || role.role, // Check first for custom role uuid and then system role name
                    projectUuid: role?.projectUuid,
                }),
                ...(role.extraRoleUuids ?? []).map((extraRoleUuid) =>
                    ScimService.generateRoleId({
                        roleUuid: extraRoleUuid,
                        projectUuid: role.projectUuid,
                    }),
                ),
            ]);

            // Filter SCIM roles to only include those the user has and convert to ScimUserRole
            const projectScimRoles = availableScimRoles
                .filter((scimRole) => userScimRoleIds.includes(scimRole.id))
                .map((scimRole) => ({
                    value: scimRole.value,
                    display: scimRole.display,
                    type: scimRole.type,
                    primary: false,
                }));

            // Combine organization and project roles
            allRoles.push(...projectScimRoles);

            return allRoles;
        } catch (error) {
            this.logger.error(
                `Failed to get user SCIM roles: ${getErrorMessage(error)}`,
                { userUuid: user.userUuid },
            );
            throw error;
        }
    }

    async listRoles({
        organizationUuid,
        startIndex = 1,
        itemsPerPage = 100,
        filter,
    }: {
        organizationUuid: string;
        startIndex?: number;
        itemsPerPage?: number;
        filter?: string;
    }): Promise<ScimListResponse<ScimRole>> {
        this.logger.info('SCIM: Listing roles', {
            organizationUuid,
            startIndex,
            itemsPerPage,
            filter,
        });
        try {
            const parsedFilter = filter ? parse(filter) : null;
            this.logger.info('SCIM: Parsed role filter', { parsedFilter });

            const {
                allScimRoles,
                projectsCount,
                systemRolesCount,
                customRolesCount,
            } = await this.getAllRoles(organizationUuid);

            // Apply filter if specified
            let filteredRoles = allScimRoles;
            if (parsedFilter?.op === 'eq') {
                const { attrPath, compValue } = parsedFilter;
                filteredRoles = allScimRoles.filter((role) => {
                    switch (attrPath) {
                        case 'value':
                            return role.value === compValue;
                        case 'display':
                            return role.display === compValue;
                        case 'type':
                            return role.type === compValue;
                        default:
                            return true;
                    }
                });
            }

            // Pagination for roles is done in memory because roles come from multiple sources
            const { page, pageSize } = ScimService.convertScimToKnexPagination(
                startIndex,
                itemsPerPage,
            );
            const offset = (page - 1) * pageSize;
            const pagedRoles = filteredRoles.slice(offset, offset + pageSize);

            this.logger.info('SCIM: Successfully listed roles', {
                organizationUuid,
                totalResults: filteredRoles.length,
                returnedCount: pagedRoles.length,
                startIndex,
                itemsPerPage: pageSize,
                projectsCount,
                systemRolesCount,
                customRolesCount,
            });

            return {
                schemas: [ScimSchemaType.LIST_RESPONSE],
                totalResults: filteredRoles.length,
                itemsPerPage: pageSize,
                startIndex,
                Resources: pagedRoles,
            };
        } catch (error) {
            this.logger.error(
                `Failed to list SCIM roles: ${getErrorMessage(error)}`,
            );
            const scimError = new ScimError({
                detail: getErrorMessage(error),
                status: ScimService.getErrorStatus(error) ?? 500,
            });
            Sentry.captureException(scimError);
            throw scimError;
        }
    }

    async getRole(organizationUuid: string, roleId: string): Promise<ScimRole> {
        try {
            this.logger.info('SCIM: Getting role', {
                roleId,
                organizationUuid,
            });
            const { allScimRoles } = await this.getAllRoles(organizationUuid);
            const role = allScimRoles.find((r) => r.id === roleId);
            if (!role) {
                throw new ScimError({
                    detail: `Role with ID ${roleId} not found`,
                    status: 404,
                    scimType: 'noTarget',
                });
            }
            this.logger.info('SCIM: Successfully retrieved role', {
                organizationUuid,
                roleId,
                roleName: role.display,
                type: role.type,
            });
            return role;
        } catch (error) {
            this.logger.error(
                `Failed to retrieve SCIM role: ${getErrorMessage(error)}`,
            );
            const scimError =
                error instanceof ScimError
                    ? error
                    : new ScimError({
                          detail: getErrorMessage(error),
                          status: ScimService.getErrorStatus(error) ?? 404,
                      });
            Sentry.captureException(scimError);
            throw scimError;
        }
    }

    static getServiceProviderConfig(): ScimServiceProviderConfig {
        return {
            schemas: [ScimSchemaType.SERVICE_PROVIDER_CONFIG],
            documentationUri: 'https://docs.lightdash.com/guides/scim',
            patch: {
                supported: true,
            },
            bulk: {
                supported: false,
            },
            filter: {
                supported: true,
                maxResults: 200,
            },
            changePassword: {
                supported: false,
            },
            sort: {
                supported: false,
            },
            etag: {
                supported: false,
            },
            authenticationSchemes: [
                {
                    type: 'oauthbearertoken',
                    name: 'OAuth Bearer Token',
                    description:
                        'Authentication scheme using the OAuth 2.0 Bearer Token standard',
                    primary: true,
                },
            ],
        };
    }

    /**
     * Type-safe mapping of ScimUser interface fields to SCIM schema attributes
     * This ensures all fields from ScimUser are covered and only those fields
     */
    private static buildUserSchemaAttributes(): ScimSchemaAttribute[] {
        // Type-safe field mapping - TypeScript will catch if ScimUser interface changes
        type ScimUserFieldMap = {
            [
                K in keyof Omit<
                    ScimUser,
                    | 'schemas'
                    | 'id'
                    | 'externalId'
                    | 'meta'
                    | ScimSchemaType.LIGHTDASH_USER_EXTENSION
                >
            ]: ScimSchemaAttribute;
        };

        // These attributes should match the ScimUser interface
        const fieldAttributeMap: ScimUserFieldMap = {
            userName: {
                name: 'userName',
                type: 'string',
                multiValued: false,
                description:
                    'Unique identifier for the User, typically used for login',
                required: true,
                caseExact: false,
                mutability: 'readWrite',
                returned: 'default',
                uniqueness: 'server',
            },
            name: {
                name: 'name',
                type: 'complex',
                multiValued: false,
                description: "The components of the user's real name",
                required: false,
                caseExact: false,
                mutability: 'readWrite',
                returned: 'default',
                uniqueness: 'none',
                subAttributes: [
                    {
                        name: 'givenName',
                        type: 'string',
                        multiValued: false,
                        description:
                            'The given name of the User, or first name',
                        required: false,
                        caseExact: false,
                        mutability: 'readWrite',
                        returned: 'default',
                        uniqueness: 'none',
                    },
                    {
                        name: 'familyName',
                        type: 'string',
                        multiValued: false,
                        description:
                            'The family name of the User, or last name',
                        required: false,
                        caseExact: false,
                        mutability: 'readWrite',
                        returned: 'default',
                        uniqueness: 'none',
                    },
                ],
            },
            active: {
                name: 'active',
                type: 'boolean',
                multiValued: false,
                description:
                    "A Boolean value indicating the User's administrative status",
                required: false,
                caseExact: false,
                mutability: 'readWrite',
                returned: 'default',
                uniqueness: 'none',
            },
            emails: {
                name: 'emails',
                type: 'complex',
                multiValued: true,
                description: 'Email addresses for the user',
                required: false,
                caseExact: false,
                mutability: 'readWrite',
                returned: 'default',
                uniqueness: 'none',
                subAttributes: [
                    {
                        name: 'value',
                        type: 'string',
                        multiValued: false,
                        description: 'Email address for the User',
                        required: true,
                        caseExact: false,
                        mutability: 'readWrite',
                        returned: 'default',
                        uniqueness: 'none',
                    },
                    {
                        name: 'primary',
                        type: 'boolean',
                        multiValued: false,
                        description:
                            'A Boolean value indicating the primary email address',
                        required: false,
                        caseExact: false,
                        mutability: 'readWrite',
                        returned: 'default',
                        uniqueness: 'none',
                    },
                ],
            },
            roles: {
                name: 'roles',
                type: 'complex',
                multiValued: true,
                description:
                    "A list of roles for the User that collectively represent who the User is, e.g., 'Student', 'Faculty'.",
                required: false,
                caseExact: false,
                mutability: 'readWrite',
                returned: 'default',
                uniqueness: 'none',
                subAttributes: [
                    {
                        name: 'value',
                        type: 'string',
                        multiValued: false,
                        description: 'The value of a role.',
                        required: true,
                        caseExact: true,
                        mutability: 'readWrite',
                        returned: 'default',
                        uniqueness: 'none',
                    },
                    {
                        name: 'display',
                        type: 'string',
                        multiValued: false,
                        description:
                            'A human-readable name, primarily used for display purposes. READ-ONLY.',
                        required: false,
                        caseExact: false,
                        mutability: 'readOnly',
                        returned: 'default',
                        uniqueness: 'none',
                    },
                    {
                        name: 'type',
                        type: 'string',
                        multiValued: false,
                        description:
                            "A label indicating the attribute's function.",
                        required: false,
                        caseExact: false,
                        canonicalValues: [],
                        mutability: 'readOnly',
                        returned: 'default',
                        uniqueness: 'none',
                    },
                    {
                        name: 'primary',
                        type: 'boolean',
                        multiValued: false,
                        description:
                            "A Boolean value indicating the 'primary' or preferred attribute value for this attribute. The primary attribute value 'true' MUST appear no more than once.",
                        required: false,
                        caseExact: false,
                        mutability: 'readOnly',
                        returned: 'default',
                        uniqueness: 'none',
                    },
                ],
            },
        };

        // Return all attributes as array - TypeScript ensures all ScimUser fields are covered
        return Object.values(fieldAttributeMap);
    }

    static getSchemas(): ScimListResponse<ScimSchema> {
        const userSchema: ScimSchema = {
            schemas: [ScimSchemaType.SCHEMA],
            id: ScimSchemaType.USER,
            name: 'User',
            description: 'User Schema - Lightdash supported attributes',
            attributes: this.buildUserSchemaAttributes(),
        };

        // These attributes should match the ScimGroup interface
        const groupSchema: ScimSchema = {
            schemas: [ScimSchemaType.SCHEMA],
            id: ScimSchemaType.GROUP,
            name: 'Group',
            description: 'Group Schema',
            attributes: [
                {
                    name: 'displayName',
                    type: 'string',
                    multiValued: false,
                    description: 'A human-readable name for the Group',
                    required: true,
                    caseExact: false,
                    mutability: 'readWrite',
                    returned: 'default',
                    uniqueness: 'none',
                },
                {
                    name: 'members',
                    type: 'complex',
                    multiValued: true,
                    description: 'A list of members of the Group',
                    required: false,
                    caseExact: false,
                    mutability: 'readWrite',
                    returned: 'default',
                    uniqueness: 'none',
                    subAttributes: [
                        {
                            name: 'value',
                            type: 'string',
                            multiValued: false,
                            description:
                                'Identifier of the member of this Group',
                            required: true,
                            caseExact: false,
                            mutability: 'readWrite',
                            returned: 'default',
                            uniqueness: 'none',
                        },
                        {
                            name: 'display',
                            type: 'string',
                            multiValued: false,
                            description:
                                'A human-readable name for the Group member',
                            required: false,
                            caseExact: false,
                            mutability: 'readWrite',
                            returned: 'default',
                            uniqueness: 'none',
                        },
                    ],
                },
            ],
        };

        const lightdashUserExtensionSchema: ScimSchema = {
            schemas: [ScimSchemaType.SCHEMA],
            id: ScimSchemaType.LIGHTDASH_USER_EXTENSION,
            name: 'Lightdash User Extension',
            description: 'Lightdash-specific User attributes',
            attributes: [
                {
                    name: 'role',
                    type: 'string',
                    multiValued: false,
                    description: 'Role of the user in the organization',
                    required: false,
                    canonicalValues: [
                        'admin',
                        'editor',
                        'interactive_viewer',
                        'viewer',
                    ],
                    caseExact: false,
                    mutability: 'readWrite',
                    returned: 'default',
                    uniqueness: 'none',
                },
            ],
        };

        const serviceProviderConfigSchema: ScimSchema = {
            schemas: [ScimSchemaType.SCHEMA],
            id: ScimSchemaType.SERVICE_PROVIDER_CONFIG,
            name: 'Service Provider Configuration',
            description:
                "Schema for representing the service provider's configuration",
            attributes: [
                {
                    name: 'documentationUri',
                    type: 'reference',
                    multiValued: false,
                    description:
                        "An HTTP-addressable URL pointing to the service provider's human-consumable help documentation",
                    required: false,
                    caseExact: false,
                    mutability: 'readOnly',
                    returned: 'default',
                    uniqueness: 'none',
                },
                {
                    name: 'patch',
                    type: 'complex',
                    multiValued: false,
                    description:
                        'A complex type that specifies PATCH configuration options',
                    required: true,
                    caseExact: false,
                    mutability: 'readOnly',
                    returned: 'default',
                    uniqueness: 'none',
                    subAttributes: [
                        {
                            name: 'supported',
                            type: 'boolean',
                            multiValued: false,
                            description:
                                'A Boolean value specifying whether or not the operation is supported',
                            required: true,
                            caseExact: false,
                            mutability: 'readOnly',
                            returned: 'default',
                            uniqueness: 'none',
                        },
                    ],
                },
                {
                    name: 'bulk',
                    type: 'complex',
                    multiValued: false,
                    description:
                        'A complex type that specifies bulk configuration options',
                    required: true,
                    caseExact: false,
                    mutability: 'readOnly',
                    returned: 'default',
                    uniqueness: 'none',
                    subAttributes: [
                        {
                            name: 'supported',
                            type: 'boolean',
                            multiValued: false,
                            description:
                                'A Boolean value specifying whether or not the operation is supported',
                            required: true,
                            caseExact: false,
                            mutability: 'readOnly',
                            returned: 'default',
                            uniqueness: 'none',
                        },
                        {
                            name: 'maxOperations',
                            type: 'integer',
                            multiValued: false,
                            description:
                                'An integer value specifying the maximum number of operations',
                            required: false,
                            caseExact: false,
                            mutability: 'readOnly',
                            returned: 'default',
                            uniqueness: 'none',
                        },
                        {
                            name: 'maxPayloadSize',
                            type: 'integer',
                            multiValued: false,
                            description:
                                'An integer value specifying the maximum payload size in bytes',
                            required: false,
                            caseExact: false,
                            mutability: 'readOnly',
                            returned: 'default',
                            uniqueness: 'none',
                        },
                    ],
                },
                {
                    name: 'filter',
                    type: 'complex',
                    multiValued: false,
                    description: 'A complex type that specifies FILTER options',
                    required: true,
                    caseExact: false,
                    mutability: 'readOnly',
                    returned: 'default',
                    uniqueness: 'none',
                    subAttributes: [
                        {
                            name: 'supported',
                            type: 'boolean',
                            multiValued: false,
                            description:
                                'A Boolean value specifying whether or not the operation is supported',
                            required: true,
                            caseExact: false,
                            mutability: 'readOnly',
                            returned: 'default',
                            uniqueness: 'none',
                        },
                        {
                            name: 'maxResults',
                            type: 'integer',
                            multiValued: false,
                            description:
                                'An integer value specifying the maximum number of resources returned',
                            required: false,
                            caseExact: false,
                            mutability: 'readOnly',
                            returned: 'default',
                            uniqueness: 'none',
                        },
                    ],
                },
                {
                    name: 'changePassword',
                    type: 'complex',
                    multiValued: false,
                    description:
                        'A complex type that specifies configuration options related to changing a password',
                    required: true,
                    caseExact: false,
                    mutability: 'readOnly',
                    returned: 'default',
                    uniqueness: 'none',
                    subAttributes: [
                        {
                            name: 'supported',
                            type: 'boolean',
                            multiValued: false,
                            description:
                                'A Boolean value specifying whether or not the operation is supported',
                            required: true,
                            caseExact: false,
                            mutability: 'readOnly',
                            returned: 'default',
                            uniqueness: 'none',
                        },
                    ],
                },
                {
                    name: 'sort',
                    type: 'complex',
                    multiValued: false,
                    description:
                        'A complex type that specifies sort result options',
                    required: true,
                    caseExact: false,
                    mutability: 'readOnly',
                    returned: 'default',
                    uniqueness: 'none',
                    subAttributes: [
                        {
                            name: 'supported',
                            type: 'boolean',
                            multiValued: false,
                            description:
                                'A Boolean value specifying whether or not sorting is supported',
                            required: true,
                            caseExact: false,
                            mutability: 'readOnly',
                            returned: 'default',
                            uniqueness: 'none',
                        },
                    ],
                },
                {
                    name: 'etag',
                    type: 'complex',
                    multiValued: false,
                    description:
                        'A complex type that specifies ETag configuration options',
                    required: true,
                    caseExact: false,
                    mutability: 'readOnly',
                    returned: 'default',
                    uniqueness: 'none',
                    subAttributes: [
                        {
                            name: 'supported',
                            type: 'boolean',
                            multiValued: false,
                            description:
                                'A Boolean value specifying whether or not the operation is supported',
                            required: true,
                            caseExact: false,
                            mutability: 'readOnly',
                            returned: 'default',
                            uniqueness: 'none',
                        },
                    ],
                },
                {
                    name: 'authenticationSchemes',
                    type: 'complex',
                    multiValued: true,
                    description:
                        'A multi-valued complex type that specifies supported authentication scheme properties',
                    required: true,
                    caseExact: false,
                    mutability: 'readOnly',
                    returned: 'default',
                    uniqueness: 'none',
                    subAttributes: [
                        {
                            name: 'type',
                            type: 'string',
                            multiValued: false,
                            description: 'The authentication scheme type',
                            required: true,
                            caseExact: false,
                            mutability: 'readOnly',
                            returned: 'default',
                            uniqueness: 'none',
                        },
                        {
                            name: 'name',
                            type: 'string',
                            multiValued: false,
                            description:
                                'The common authentication scheme name',
                            required: true,
                            caseExact: false,
                            mutability: 'readOnly',
                            returned: 'default',
                            uniqueness: 'none',
                        },
                        {
                            name: 'description',
                            type: 'string',
                            multiValued: false,
                            description:
                                'A description of the authentication scheme',
                            required: true,
                            caseExact: false,
                            mutability: 'readOnly',
                            returned: 'default',
                            uniqueness: 'none',
                        },
                        {
                            name: 'specUri',
                            type: 'reference',
                            multiValued: false,
                            description:
                                'An HTTP-addressable URL pointing to the authentication scheme specification',
                            required: false,
                            caseExact: false,
                            mutability: 'readOnly',
                            returned: 'default',
                            uniqueness: 'none',
                        },
                        {
                            name: 'documentationUri',
                            type: 'reference',
                            multiValued: false,
                            description:
                                'An HTTP-addressable URL pointing to the authentication scheme usage documentation',
                            required: false,
                            caseExact: false,
                            mutability: 'readOnly',
                            returned: 'default',
                            uniqueness: 'none',
                        },
                        {
                            name: 'primary',
                            type: 'boolean',
                            multiValued: false,
                            description:
                                'A Boolean value indicating the primary authentication scheme',
                            required: false,
                            caseExact: false,
                            mutability: 'readOnly',
                            returned: 'default',
                            uniqueness: 'none',
                        },
                    ],
                },
            ],
        };

        const resourceTypeSchema: ScimSchema = {
            schemas: [ScimSchemaType.SCHEMA],
            id: ScimSchemaType.RESOURCE_TYPE,
            name: 'Resource Type',
            description:
                'Specifies the schema that describes a SCIM resource type',
            attributes: [
                {
                    name: 'id',
                    type: 'string',
                    multiValued: false,
                    description: "The resource type's server unique id",
                    required: false,
                    caseExact: false,
                    mutability: 'readOnly',
                    returned: 'default',
                    uniqueness: 'none',
                },
                {
                    name: 'name',
                    type: 'string',
                    multiValued: false,
                    description: 'The resource type name',
                    required: true,
                    caseExact: false,
                    mutability: 'readOnly',
                    returned: 'default',
                    uniqueness: 'none',
                },
                {
                    name: 'description',
                    type: 'string',
                    multiValued: false,
                    description:
                        "The resource type's human-readable description",
                    required: false,
                    caseExact: false,
                    mutability: 'readOnly',
                    returned: 'default',
                    uniqueness: 'none',
                },
                {
                    name: 'endpoint',
                    type: 'reference',
                    multiValued: false,
                    description:
                        "The resource type's HTTP-addressable endpoint relative to the Base URL",
                    required: true,
                    caseExact: false,
                    mutability: 'readOnly',
                    returned: 'default',
                    uniqueness: 'none',
                },
                {
                    name: 'schema',
                    type: 'reference',
                    multiValued: false,
                    description: "The resource type's primary/base schema URI",
                    required: true,
                    caseExact: false,
                    mutability: 'readOnly',
                    returned: 'default',
                    uniqueness: 'none',
                },
                {
                    name: 'schemaExtensions',
                    type: 'complex',
                    multiValued: true,
                    description:
                        "A list of URIs of the resource type's schema extensions",
                    required: false,
                    caseExact: false,
                    mutability: 'readOnly',
                    returned: 'default',
                    uniqueness: 'none',
                    subAttributes: [
                        {
                            name: 'schema',
                            type: 'reference',
                            multiValued: false,
                            description: 'The URI of a schema extension',
                            required: true,
                            caseExact: false,
                            mutability: 'readOnly',
                            returned: 'default',
                            uniqueness: 'none',
                        },
                        {
                            name: 'required',
                            type: 'boolean',
                            multiValued: false,
                            description:
                                'A Boolean value that specifies whether or not the schema extension is required',
                            required: true,
                            caseExact: false,
                            mutability: 'readOnly',
                            returned: 'default',
                            uniqueness: 'none',
                        },
                    ],
                },
            ],
        };

        const roleSchema: ScimSchema = {
            schemas: [ScimSchemaType.SCHEMA],
            id: ScimSchemaType.ROLE,
            name: 'Role',
            description: 'Role Schema',
            attributes: [
                {
                    name: 'value',
                    type: 'string',
                    multiValued: false,
                    description: 'The value of the role',
                    required: true,
                    caseExact: false,
                    mutability: 'readOnly',
                    returned: 'default',
                    uniqueness: 'none',
                },
                {
                    name: 'display',
                    type: 'string',
                    multiValued: false,
                    description: 'Human-readable name for the role',
                    required: false,
                    caseExact: false,
                    mutability: 'readOnly',
                    returned: 'default',
                    uniqueness: 'none',
                },
                {
                    name: 'type',
                    type: 'string',
                    multiValued: false,
                    description: 'Label indicating the role function',
                    required: false,
                    caseExact: false,
                    mutability: 'readOnly',
                    returned: 'default',
                    uniqueness: 'none',
                },
                {
                    name: 'supported',
                    type: 'boolean',
                    multiValued: false,
                    description: 'Boolean indicating if the role is usable',
                    required: true,
                    caseExact: false,
                    mutability: 'readOnly',
                    returned: 'default',
                    uniqueness: 'none',
                },
            ],
        };

        const schemas = [
            userSchema,
            groupSchema,
            roleSchema,
            lightdashUserExtensionSchema,
            serviceProviderConfigSchema,
            resourceTypeSchema,
        ];

        return {
            schemas: [ScimSchemaType.LIST_RESPONSE],
            totalResults: schemas.length,
            itemsPerPage: schemas.length,
            startIndex: 1,
            Resources: schemas,
        };
    }

    static getResourceTypes(): ScimListResponse<ScimResourceType> {
        // Get base URL from environment or use default
        const baseUrl = process.env.SITE_URL || 'http://localhost:8080';

        const resources: ScimResourceType[] = [
            {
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
                    location: `${baseUrl}/api/v1/scim/v2/ResourceTypes/User`,
                },
            },
            {
                schemas: [ScimSchemaType.RESOURCE_TYPE],
                id: 'Group',
                name: 'Group',
                description: 'Group',
                endpoint: '/Groups',
                schema: ScimSchemaType.GROUP,
                meta: {
                    resourceType: 'ResourceType',
                    location: `${baseUrl}/api/v1/scim/v2/ResourceTypes/Group`,
                },
            },
            {
                schemas: [ScimSchemaType.RESOURCE_TYPE],
                id: 'Role',
                name: 'Role',
                description: 'Role',
                endpoint: '/Roles',
                schema: ScimSchemaType.ROLE,
                meta: {
                    resourceType: 'ResourceType',
                    location: `${baseUrl}/api/v1/scim/v2/ResourceTypes/Role`,
                },
            },
        ];

        return {
            schemas: [ScimSchemaType.LIST_RESPONSE],
            totalResults: resources.length,
            itemsPerPage: resources.length,
            startIndex: 1,
            Resources: resources,
        };
    }
}
