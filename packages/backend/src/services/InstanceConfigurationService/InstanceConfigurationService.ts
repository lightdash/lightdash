import {
    AllowedEmailDomains,
    CreateGroupAttributeValue,
    CreateProject,
    CreateUserAttribute,
    CreateWarehouseCredentials,
    DbtProjectConfig,
    DbtVersionOptionLatest,
    getErrorMessage,
    isGitProjectType,
    isSystemRole,
    NotFoundError,
    OrganizationMemberRole,
    ParameterError,
    ProjectMemberRole,
    ProjectType,
    RequestMethod,
    ServiceAccountScope,
    UnexpectedServerError,
    UpdateProject,
    validateOrganizationEmailDomains,
    WarehouseTypes,
} from '@lightdash/common';
import { LightdashAnalytics } from '../../analytics/LightdashAnalytics';
import {
    LightdashConfig,
    MultiProjectSetupEntry,
} from '../../config/parseConfig';
import { EmbedModel } from '../../ee/models/EmbedModel';
import { ServiceAccountModel } from '../../ee/models/ServiceAccountModel';
import type { AnalyticsProjectService } from '../../ee/services/AnalyticsProjectService/AnalyticsProjectService';
import { PersonalAccessTokenModel } from '../../models/DashboardModel/PersonalAccessTokenModel';
import { EmailModel } from '../../models/EmailModel';
import { GroupsModel } from '../../models/GroupsModel';
import { OrganizationAllowedEmailDomainsModel } from '../../models/OrganizationAllowedEmailDomainsModel';
import { OrganizationModel } from '../../models/OrganizationModel';
import { ProjectModel } from '../../models/ProjectModel/ProjectModel';
import { RolesModel } from '../../models/RolesModel';
import { UserAttributesModel } from '../../models/UserAttributesModel';
import { UserModel } from '../../models/UserModel';
import { EncryptionUtil } from '../../utils/EncryptionUtil/EncryptionUtil';
import { BaseService } from '../BaseService';
import { ProjectService } from '../ProjectService/ProjectService';

const UPDATED_SERVICE_ACCOUNT_DESCRIPTION = 'Updated service account';

type InstanceConfigurationServiceArguments = {
    lightdashConfig: LightdashConfig;
    analytics: LightdashAnalytics;
    organizationModel: OrganizationModel;
    projectModel: ProjectModel;
    userModel: UserModel;

    organizationAllowedEmailDomainsModel: OrganizationAllowedEmailDomainsModel;
    personalAccessTokenModel: PersonalAccessTokenModel;
    emailModel: EmailModel;
    projectService: ProjectService; // For compiling project on new setup
    serviceAccountModel?: ServiceAccountModel; // For creating service account on new setup
    embedModel?: EmbedModel; // For updating embed settings on new setup
    encryptionUtil: EncryptionUtil; // For encrypting embed secrets
    userAttributesModel: UserAttributesModel; // For declaring user attributes as config
    groupsModel: GroupsModel; // For resolving attribute group mappings by name
    rolesModel: RolesModel; // For resolving custom roles by name + existing group access
    analyticsProjectService?: Pick<
        AnalyticsProjectService,
        'ensure' | 'ensureForOrganization'
    >; // For provisioning the usage analytics project on setup
};

export class InstanceConfigurationService extends BaseService {
    private readonly lightdashConfig: LightdashConfig;

    private readonly analytics: LightdashAnalytics;

    private readonly organizationModel: OrganizationModel;

    private readonly projectModel: ProjectModel;

    private readonly userModel: UserModel;

    private readonly organizationAllowedEmailDomainsModel: OrganizationAllowedEmailDomainsModel;

    private readonly personalAccessTokenModel: PersonalAccessTokenModel;

    private readonly emailModel: EmailModel;

    private readonly projectService: ProjectService;

    private readonly serviceAccountModel?: ServiceAccountModel;

    private readonly embedModel?: EmbedModel;

    private readonly encryptionUtil: EncryptionUtil;

    private readonly userAttributesModel: UserAttributesModel;

    private readonly groupsModel: GroupsModel;

    private readonly rolesModel: RolesModel;

    private readonly analyticsProjectService: InstanceConfigurationServiceArguments['analyticsProjectService'];

    constructor({
        lightdashConfig,
        analytics,
        organizationModel,
        projectModel,
        userModel,
        organizationAllowedEmailDomainsModel,
        personalAccessTokenModel,
        emailModel,
        projectService,
        serviceAccountModel,
        embedModel,
        encryptionUtil,
        userAttributesModel,
        groupsModel,
        rolesModel,
        analyticsProjectService,
    }: InstanceConfigurationServiceArguments) {
        super();
        this.lightdashConfig = lightdashConfig;
        this.analytics = analytics;
        this.organizationModel = organizationModel;
        this.projectModel = projectModel;
        this.userModel = userModel;
        this.organizationAllowedEmailDomainsModel =
            organizationAllowedEmailDomainsModel;
        this.personalAccessTokenModel = personalAccessTokenModel;
        this.emailModel = emailModel;
        this.projectService = projectService;
        this.serviceAccountModel = serviceAccountModel;
        this.embedModel = embedModel;
        this.encryptionUtil = encryptionUtil;
        this.userAttributesModel = userAttributesModel;
        this.groupsModel = groupsModel;
        this.rolesModel = rolesModel;
        this.analyticsProjectService = analyticsProjectService;
    }

    async initializeInstance() {
        // No permissions check here, there are no users yet
        // No initial setup, we skip this step
        if (!this.lightdashConfig.initialSetup) {
            this.logger.debug(`No initial setup config found, skipping`);
            return;
        }
        try {
            const setup = this.lightdashConfig.initialSetup;
            // If no project is set, we can create a new one using environment variables
            const hasOrgs = await this.organizationModel.hasOrgs();

            if (hasOrgs) {
                this.logger.debug(
                    `Initial setup: There is already an organization, we skip this initial setup`,
                );
                return;
            }
            const hasAnyProjects = await this.projectModel.hasAnyProjects();

            if (hasAnyProjects) {
                // This should not happen, since we can't have projects without orgs
                throw new UnexpectedServerError(
                    `Initial setup: cannot initialize instance, there are already defined projects. Exiting`,
                );
            }

            // No organization and no projects, we can create a new one
            // using the initial setup config
            this.logger.debug(
                `Initial setup: Creating organization "${setup.organization.name}"`,
            );

            const { organizationUuid } = await this.organizationModel.create({
                name: setup.organization.name,
            });

            this.logger.info(
                `Initial setup: Organization "${organizationUuid}" created`,
            );

            this.logger.debug(
                `Initial setup: Creating admin user with email "${setup.organization.admin.email}"`,
            );

            // We need `AUTH_ENABLE_OIDC_TO_EMAIL_LINKING=true`
            // So the user can login using SSO for the pending user
            const { email, name: adminName } = setup.organization.admin;
            const user = await this.userModel.createPendingUser(
                organizationUuid,
                {
                    firstName: adminName.split(' ')[0],
                    lastName: adminName.split(' ').slice(1).join(' '),
                    email,
                    role: OrganizationMemberRole.ADMIN,
                    password: undefined,
                },
            );
            // whatever email they use here will be trusted. And any user with an OIDC account with that email will access the admin user.
            await this.emailModel.verifyUserEmailIfExists(user.userUuid, email);

            this.logger.info(`Initial setup: User ${user.userUuid} created`);

            const sessionUser =
                await this.userModel.findSessionUserAndOrgByUuid(
                    user.userUuid,
                    organizationUuid,
                );

            await this.initializeMultipleProjects(
                setup.projects,
                user.userUuid,
                organizationUuid,
            );

            // Optional steps are performed at the end
            if (
                setup.organization.emailDomains &&
                setup.organization.emailDomains.length > 0
            ) {
                this.logger.debug(
                    `Initial setup: Whitelisting domains "${setup.organization.emailDomains.join(
                        ', ',
                    )}"`,
                );
                const { emailDomains } = setup.organization;
                // Validates input
                const error = validateOrganizationEmailDomains(emailDomains);
                if (error) {
                    throw new ParameterError(error);
                }
                const allowedDomains: AllowedEmailDomains = {
                    organizationUuid,
                    emailDomains,
                    role: setup.organization.defaultRole,
                    projects: [],
                };
                await this.organizationAllowedEmailDomainsModel.upsertAllowedEmailDomains(
                    allowedDomains,
                );

                this.logger.info(
                    `Initial setup: Whitelisted domains "${setup.organization.emailDomains.join(
                        ', ',
                    )}"`,
                );
            } else {
                this.logger.info(
                    `Initial setup: No whitelisted domains, skipping`,
                );
            }

            if (setup.serviceAccount && this.serviceAccountModel) {
                this.logger.debug(`Initial setup: creating service account`);
                await this.serviceAccountModel.save(
                    sessionUser,
                    {
                        organizationUuid,
                        expiresAt: setup.serviceAccount.expirationTime,
                        description: 'Initial setup service account',
                        scopes: [ServiceAccountScope.ORG_ADMIN],
                    },
                    setup.serviceAccount.token,
                );
                this.logger.info(`Initial setup: service account created`);
            } else {
                this.logger.info(
                    `Initial setup: No service account token provided, skipping`,
                );
            }

            if (setup.apiKey) {
                this.logger.debug(`Initial setup: creating API key`);

                await this.personalAccessTokenModel.save(sessionUser, {
                    expiresAt: setup.apiKey.expirationTime,
                    description: 'Initial setup API token',
                    autoGenerated: false,
                    token: setup.apiKey.token,
                });
                this.logger.info(`Initial setup: API key created`);
            } else {
                this.logger.info(
                    `Initial setup: No API key provided, skipping`,
                );
            }
        } catch (error) {
            this.logger.error(
                `Initial setup: Error initializing project: ${error}`,
            );
            throw error;
        }
    }

    /**
     * Initialize projects from the setup config.
     * Each project is created with its own warehouse and dbt connections.
     */
    private async initializeMultipleProjects(
        projects: MultiProjectSetupEntry[],
        userUuid: string,
        organizationUuid: string,
    ) {
        /* eslint-disable no-await-in-loop */
        for (const entry of projects) {
            this.logger.debug(
                `Initial setup: Creating project "${entry.name}"`,
            );

            const createProject: CreateProject = {
                name: entry.name,
                type: ProjectType.DEFAULT,
                warehouseConnection: entry.warehouseConnection,
                copyWarehouseConnectionFromUpstreamProject: undefined,
                dbtConnection: entry.dbtConnection,
                upstreamProjectUuid: undefined,
                dbtVersion: entry.dbtVersion ?? DbtVersionOptionLatest.LATEST,
            };

            const projectUuid = await this.projectModel.create(
                userUuid,
                organizationUuid,
                createProject,
            );
            this.logger.info(
                `Initial setup: Project "${entry.name}" created with UUID ${projectUuid}`,
            );

            const sessionUser =
                await this.userModel.findSessionUserAndOrgByUuid(
                    userUuid,
                    organizationUuid,
                );
            await this.projectService.scheduleCompileProject(
                sessionUser,
                projectUuid,
                RequestMethod.BACKEND,
                true,
            );

            // Apply embed config if present for this project
            if (entry.embed) {
                const adminEmail =
                    this.lightdashConfig.updateSetup?.organization?.admin
                        ?.email;
                await this.updateEmbedForProject(
                    projectUuid,
                    entry.embed,
                    adminEmail,
                );
            }
        }
        /* eslint-enable no-await-in-loop */
    }

    /**
     * Update or create multiple projects from LD_SETUP_PROJECTS env var.
     * Projects are matched by name. If a project doesn't exist, it is created.
     * Throws if multiple projects share the same name.
     */
    private async updateMultipleProjectsConfiguration(
        projects: MultiProjectSetupEntry[],
    ) {
        const adminEmail =
            this.lightdashConfig.updateSetup?.organization?.admin?.email;

        /* eslint-disable no-await-in-loop */
        for (const entry of projects) {
            const projectUuids =
                await this.projectModel.getDefaultProjectUuidsByName(
                    entry.name,
                );

            if (projectUuids.length > 1) {
                throw new ParameterError(
                    `Multiple projects found with name "${entry.name}". Project names must be unique when using LD_SETUP_PROJECTS.`,
                );
            }

            let projectUuid: string;

            if (projectUuids.length === 0) {
                // Project doesn't exist yet — create it
                projectUuid = await this.createProjectFromSetup(entry);
            } else {
                [projectUuid] = projectUuids;
                this.logger.debug(
                    `Update instance: Updating project "${entry.name}" (${projectUuid})`,
                );

                const project =
                    await this.projectModel.getWithSensitiveFields(projectUuid);

                const updatedProject: UpdateProject = {
                    ...project,
                    warehouseConnection: entry.warehouseConnection,
                    dbtConnection: entry.dbtConnection,
                    dbtVersion: entry.dbtVersion ?? project.dbtVersion,
                };

                await this.projectModel.update(
                    projectUuid,
                    updatedProject,
                    null,
                );

                this.logger.info(
                    `Update instance: Updated project "${entry.name}" (${projectUuid})`,
                );
            }

            // Apply embed config if present for this project
            if (entry.embed) {
                await this.updateEmbedForProject(
                    projectUuid,
                    entry.embed,
                    adminEmail,
                );
            }
        }
        /* eslint-enable no-await-in-loop */
    }

    /**
     * Create a project from a multi-project setup entry.
     * Finds the admin user from LD_SETUP_ADMIN_EMAIL and the org to create the project in.
     */
    private async createProjectFromSetup(
        entry: MultiProjectSetupEntry,
    ): Promise<string> {
        const adminEmail =
            this.lightdashConfig.updateSetup?.organization?.admin?.email;
        if (!adminEmail) {
            throw new ParameterError(
                `LD_SETUP_ADMIN_EMAIL is required to create project "${entry.name}" from LD_SETUP_PROJECTS`,
            );
        }

        const sessionUser =
            await this.userModel.findSessionUserByPrimaryEmail(adminEmail);
        if (!sessionUser) {
            throw new NotFoundError(
                `Admin user "${adminEmail}" not found. Cannot create project "${entry.name}".`,
            );
        }

        const orgUuid = await this.getSingleOrg();

        const createProject: CreateProject = {
            name: entry.name,
            type: ProjectType.DEFAULT,
            warehouseConnection: entry.warehouseConnection,
            copyWarehouseConnectionFromUpstreamProject: undefined,
            dbtConnection: entry.dbtConnection,
            upstreamProjectUuid: undefined,
            dbtVersion: entry.dbtVersion ?? DbtVersionOptionLatest.LATEST,
        };

        const projectUuid = await this.projectModel.create(
            sessionUser.userUuid,
            orgUuid,
            createProject,
        );
        this.logger.info(
            `Update instance: Created project "${entry.name}" (${projectUuid})`,
        );

        await this.projectService.scheduleCompileProject(
            sessionUser,
            projectUuid,
            RequestMethod.BACKEND,
            true,
        );

        return projectUuid;
    }

    /**
     * Update API key for admin
     * revoke other existing PATs for the admin.
     */
    private async updateApiKeyForAdmin(config: LightdashConfig['updateSetup']) {
        if (!config) return;

        const adminEmail = config.organization?.admin?.email;

        if (config.apiKey?.token && adminEmail) {
            this.logger.debug(
                `Update instance: Updating API key for user ${adminEmail}`,
            );
            const sessionUser =
                await this.userModel.findSessionUserByPrimaryEmail(adminEmail);
            if (!sessionUser) {
                this.logger.warn(
                    `Update instance: User ${adminEmail} not found, skipping API key update`,
                );
                return;
            }
            // Revoke other existing PATs for the admin.
            await this.personalAccessTokenModel.deleteAllTokensForUser(
                sessionUser.userId,
            );
            // Create new PAT
            await this.personalAccessTokenModel.save(sessionUser, {
                expiresAt: config.apiKey.expirationTime,
                description: 'Updated API token',
                autoGenerated: false,
                token: config.apiKey.token,
            });
            this.logger.info(
                `Update instance: Updated API key for user ${adminEmail}`,
            );
        }
    }

    /*
     * Update API key for service account
     */
    private async updateServiceAccountForAdmin(
        config: LightdashConfig['updateSetup'],
    ) {
        if (!config) return;

        if (config.serviceAccount && this.serviceAccountModel) {
            // This will throw an error if there is not exactly 1 org
            const orgUuid = await this.getSingleOrg();
            this.logger.debug(
                `Update instance: Updating API key for service account`,
            );
            const existingServiceAccounts =
                await this.serviceAccountModel.getAllForOrganization(orgUuid, [
                    ServiceAccountScope.ORG_ADMIN,
                ]);
            // Reuse the account a previous restart created: deleting it keeps
            // its user as an org admin, so recreating adds one per restart.
            const reusableServiceAccount = existingServiceAccounts.find(
                (sa) => sa.description === UPDATED_SERVICE_ACCOUNT_DESCRIPTION,
            );
            const staleServiceAccounts = existingServiceAccounts.filter(
                (sa) => sa.uuid !== reusableServiceAccount?.uuid,
            );
            this.logger.debug(
                `Update instance: Deleting ${staleServiceAccounts.length} existing service accounts`,
            );

            // All other service accounts with the org admin scope are deleted.
            await Promise.all(
                staleServiceAccounts.map((sa) =>
                    this.serviceAccountModel?.delete(sa.uuid, null),
                ),
            );

            if (reusableServiceAccount) {
                await this.serviceAccountModel.replaceToken({
                    serviceAccountUuid: reusableServiceAccount.uuid,
                    token: config.serviceAccount.token,
                    expiresAt: config.serviceAccount.expirationTime,
                });
            } else {
                await this.serviceAccountModel.save(
                    undefined, // user
                    {
                        organizationUuid: orgUuid,
                        expiresAt: config.serviceAccount.expirationTime,
                        description: UPDATED_SERVICE_ACCOUNT_DESCRIPTION,
                        scopes: [ServiceAccountScope.ORG_ADMIN],
                    },
                    config.serviceAccount.token,
                );
            }

            this.logger.info(
                `Update instance: Updated service account for org ${orgUuid}`,
            );
        } else {
            this.logger.debug(
                `Update instance: No service account token provided, skipping`,
            );
        }
    }

    /**
     * Update one or many of the following properties on the configuration
     * - Github dbt PAT
     * - Databricks project httpPath
     * - Databricks project dbtVersion
     */
    private async updateProjectConfiguration(
        config: LightdashConfig['updateSetup'],
    ) {
        if (!config) return;

        if (
            config.dbt?.personal_access_token ||
            config.project?.httpPath ||
            config.project?.dbtVersion ||
            config.project?.personalAccessToken
        ) {
            // This will throw an error if there is not exactly 1 project
            const projectUuid = await this.getSingleProject();
            this.logger.debug(
                `Update instance: Updating configuration for project ${projectUuid}`,
            );

            const project =
                await this.projectModel.getWithSensitiveFields(projectUuid);

            const { warehouseConnection, dbtConnection } = project;

            if (!warehouseConnection) {
                throw new ParameterError(
                    `Project ${projectUuid} has no warehouse connection`,
                );
            }

            // Update dbt connection
            let updatedDbtConnection: DbtProjectConfig | undefined;
            if (config.dbt?.personal_access_token) {
                if (!isGitProjectType(dbtConnection)) {
                    throw new ParameterError(
                        `Project ${projectUuid} is not a git project`,
                    );
                }
                updatedDbtConnection = {
                    ...dbtConnection,
                    personal_access_token: config.dbt.personal_access_token,
                };
            }
            // Update warehouse connection
            let updatedWarehouseConnection:
                | CreateWarehouseCredentials
                | undefined;
            if (
                config.project?.httpPath ||
                config.project?.personalAccessToken
            ) {
                if (warehouseConnection.type !== WarehouseTypes.DATABRICKS) {
                    throw new ParameterError(
                        `Project ${projectUuid} is not a Databricks project. Only Databricks projects are supported at the moment.`,
                    );
                }
                updatedWarehouseConnection = {
                    ...warehouseConnection,
                    ...(config.project.httpPath && {
                        httpPath: config.project.httpPath,
                    }),
                    ...(config.project.personalAccessToken && {
                        personalAccessToken: config.project.personalAccessToken,
                    }),
                };
            }

            const updatedProject: UpdateProject = {
                ...project,
                warehouseConnection:
                    updatedWarehouseConnection ?? warehouseConnection,
                dbtVersion: config.project?.dbtVersion || project.dbtVersion,
                dbtConnection: updatedDbtConnection ?? dbtConnection,
            };

            await this.projectModel.update(projectUuid, updatedProject, null);

            this.logger.info(
                `Update instance: Updated configuration for project ${projectUuid}`,
            );
        } else {
            this.logger.debug(`Update instance: No configuration to update`);
        }
    }

    private async getSingleOrg() {
        const configOrgUuid =
            this.lightdashConfig.updateSetup?.organizationUuid;

        if (configOrgUuid) {
            const orgUuids = await this.organizationModel.getOrgUuids();
            if (!orgUuids.includes(configOrgUuid)) {
                throw new ParameterError(
                    `Organization with UUID "${configOrgUuid}" (from LD_SETUP_ORGANIZATION_UUID) not found`,
                );
            }
            return configOrgUuid;
        }

        const orgUuids = await this.organizationModel.getOrgUuids();
        if (orgUuids.length !== 1) {
            throw new ParameterError(
                `There must be exactly 1 organization to update instance configuration. Set LD_SETUP_ORGANIZATION_UUID to target a specific organization, remove all the LD_SETUP* env variables, or keep only one organization to continue`,
            );
        }
        return orgUuids[0];
    }

    private async getSingleProject() {
        const configProjectUuid = this.lightdashConfig.updateSetup?.projectUuid;

        if (configProjectUuid) {
            const projectUuids =
                await this.projectModel.getDefaultProjectUuids();
            if (!projectUuids.includes(configProjectUuid)) {
                throw new ParameterError(
                    `Project with UUID "${configProjectUuid}" (from LD_SETUP_PROJECT_UUID) not found`,
                );
            }
            return configProjectUuid;
        }

        const projectUuids = await this.projectModel.getDefaultProjectUuids();
        if (projectUuids.length !== 1) {
            throw new ParameterError(
                `There must be exactly 1 project to update instance configuration. Set LD_SETUP_PROJECT_UUID to target a specific project, remove all the LD_SETUP* env variables, or keep only one project to continue`,
            );
        }
        return projectUuids[0];
    }

    private async updateOrganizationDefaultRole(
        config: NonNullable<LightdashConfig['updateSetup']>,
    ) {
        if (
            !config.organization?.defaultRole ||
            !config.organization?.emailDomains ||
            config.organization.emailDomains.length === 0
        ) {
            this.logger.debug(
                `Update instance: No default role config found, skipping`,
            );
            return;
        }

        const orgUuid = await this.getSingleOrg();

        const { emailDomains } = config.organization;
        // Validates input
        const error = validateOrganizationEmailDomains(emailDomains);
        if (error) {
            throw new ParameterError(error);
        }
        const allowedDomains: AllowedEmailDomains = {
            organizationUuid: orgUuid,
            emailDomains,
            role: config.organization.defaultRole,
            projects: [],
        };
        await this.organizationAllowedEmailDomainsModel.upsertAllowedEmailDomains(
            allowedDomains,
        );

        this.logger.info(
            `Update instance: Updated default role to ${
                config.organization.defaultRole
            } for domains "${emailDomains.join(
                ', ',
            )}" in organization ${orgUuid}`,
        );
    }

    private async updateEmbedForProject(
        projectUuid: string,
        embedConfig: { secret?: string; allowAllDashboards?: boolean },
        adminEmail?: string,
    ) {
        if (!this.embedModel) return;

        const { secret, allowAllDashboards } = embedConfig;
        if (allowAllDashboards === undefined && !secret) return;

        if (secret) {
            let userUuid: string | undefined;
            if (adminEmail) {
                const sessionUser =
                    await this.userModel.findSessionUserByPrimaryEmail(
                        adminEmail,
                    );
                userUuid = sessionUser?.userUuid;
            }

            if (!userUuid) {
                throw new ParameterError(
                    `Setting embed secret requires LD_SETUP_ADMIN_EMAIL`,
                );
            }

            const encodedSecret = this.encryptionUtil.encrypt(secret);

            await this.embedModel.save(
                projectUuid,
                encodedSecret,
                userUuid,
                [],
                allowAllDashboards ?? false,
            );
            this.logger.info(
                `Embed configured for project ${projectUuid} with allowAllDashboards=${
                    allowAllDashboards ?? false
                }`,
            );
        } else if (allowAllDashboards) {
            await this.embedModel.updateDashboards(projectUuid, {
                dashboardUuids: [],
                allowAllDashboards,
            });
            this.logger.info(
                `Embed allowAllDashboards enabled for project ${projectUuid}`,
            );
        }
    }

    private async updateEmbedSettingsForInstance(
        config: NonNullable<LightdashConfig['updateSetup']>,
    ) {
        if (!config.embed || !this.embedModel) return;

        const { allowAllDashboards, secret } = config.embed;
        if (allowAllDashboards === undefined && !secret) return;

        try {
            const projectUuid = await this.getSingleProject();
            const adminEmail = config.organization?.admin?.email;
            await this.updateEmbedForProject(
                projectUuid,
                { secret, allowAllDashboards },
                adminEmail,
            );
        } catch (error) {
            this.logger.error(`Error updating embed settings: ${error}`);
        }
    }

    /**
     * Reconcile user attributes declared via LD_SETUP_USER_ATTRIBUTES. Upserts
     * each declared attribute by name and resolves its group mappings by group
     * name. Groups that don't exist yet (e.g. not yet synced from SCIM) are
     * skipped with a warning and reconciled on a later deploy — never fatal.
     * Attributes not listed in config are left untouched (non-destructive).
     */
    private async updateUserAttributesConfiguration(
        config: NonNullable<LightdashConfig['updateSetup']>,
    ) {
        if (!config.userAttributes || config.userAttributes.length === 0) {
            this.logger.debug(
                `Update instance: No user attributes config found, skipping`,
            );
            return;
        }

        const organizationUuid = await this.getSingleOrg();
        const existingAttributes = await this.userAttributesModel.find({
            organizationUuid,
        });

        /* eslint-disable no-await-in-loop */
        for (const entry of config.userAttributes) {
            const groups: CreateGroupAttributeValue[] = [];
            for (const mapping of entry.groups) {
                const { data } = await this.groupsModel.find({
                    organizationUuid,
                    name: mapping.group,
                });
                const group = data.find((g) => g.name === mapping.group);
                if (group) {
                    groups.push({
                        groupUuid: group.uuid,
                        values: mapping.values,
                    });
                } else {
                    this.logger.warn(
                        `Update instance: group "${mapping.group}" for user attribute "${entry.name}" not found (not yet synced?); skipping this mapping`,
                    );
                }
            }

            const payload: CreateUserAttribute = {
                name: entry.name,
                description: entry.description,
                attributeDefault: entry.attributeDefault,
                users: [],
                groups,
            };

            const existing = existingAttributes.find(
                (a) => a.name === entry.name,
            );
            if (existing) {
                await this.userAttributesModel.update(
                    organizationUuid,
                    existing.uuid,
                    payload,
                );
                this.logger.info(
                    `Update instance: Updated user attribute "${entry.name}"`,
                );
            } else {
                await this.userAttributesModel.create(
                    organizationUuid,
                    payload,
                );
                this.logger.info(
                    `Update instance: Created user attribute "${entry.name}"`,
                );
            }
        }
        /* eslint-enable no-await-in-loop */
    }

    /**
     * Reconcile group → project role assignments declared via
     * LD_SETUP_GROUP_PROJECT_ACCESS. For each entry resolves the project (by
     * uuid or name), the group (by name) and the role (system role string, or a
     * custom role resolved by name to its uuid), then upserts the group's
     * project access. Anything that can't be resolved yet (e.g. SCIM groups or
     * custom roles not yet synced) is skipped with a warning and reconciled on a
     * later deploy — never fatal. Accesses not listed are left untouched
     * (non-destructive).
     */
    private async updateGroupProjectAccessConfiguration(
        config: NonNullable<LightdashConfig['updateSetup']>,
    ) {
        if (
            !config.groupProjectAccess ||
            config.groupProjectAccess.length === 0
        ) {
            this.logger.debug(
                `Update instance: No group project access config found, skipping`,
            );
            return;
        }

        const organizationUuid = await this.getSingleOrg();
        const customRoles = await this.rolesModel.getRolesByOrganizationUuid(
            organizationUuid,
            'user',
        );

        /* eslint-disable no-await-in-loop */
        for (const entry of config.groupProjectAccess) {
            await this.reconcileGroupProjectAccessEntry(
                entry,
                organizationUuid,
                customRoles,
            );
        }
        /* eslint-enable no-await-in-loop */
    }

    /**
     * Reconcile a single LD_SETUP_GROUP_PROJECT_ACCESS entry. Resolves project,
     * group and role; any that can't be resolved are warned-and-skipped (never
     * fatal). Adds access when absent, updates it when the role differs, and is
     * a no-op when it already matches.
     */
    private async reconcileGroupProjectAccessEntry(
        entry: NonNullable<
            NonNullable<LightdashConfig['updateSetup']>['groupProjectAccess']
        >[number],
        organizationUuid: string,
        customRoles: Awaited<
            ReturnType<RolesModel['getRolesByOrganizationUuid']>
        >,
    ) {
        // Resolve the project — projectUuid wins over projectName.
        let projectUuid: string | undefined;
        if (entry.projectUuid) {
            try {
                await this.projectModel.getSummary(entry.projectUuid);
                projectUuid = entry.projectUuid;
            } catch {
                projectUuid = undefined;
            }
        } else if (entry.projectName) {
            const [firstUuid] =
                await this.projectModel.getDefaultProjectUuidsByName(
                    entry.projectName,
                );
            projectUuid = firstUuid;
        }
        if (!projectUuid) {
            this.logger.warn(
                `Update instance: project "${
                    entry.projectUuid ?? entry.projectName
                }" for group "${entry.groupName}" not found; skipping`,
            );
            return;
        }

        // Resolve the group by name.
        const { data: groups } = await this.groupsModel.find({
            organizationUuid,
            name: entry.groupName,
        });
        const group = groups.find((g) => g.name === entry.groupName);
        if (!group) {
            this.logger.warn(
                `Update instance: group "${entry.groupName}" not found (not yet synced?); skipping`,
            );
            return;
        }

        // Resolve the role: system role as-is, else custom role by name.
        let resolvedRole: string;
        if (isSystemRole(entry.role)) {
            resolvedRole = entry.role;
        } else {
            const customRole = customRoles.find((r) => r.name === entry.role);
            if (!customRole) {
                this.logger.warn(
                    `Update instance: role "${entry.role}" for group "${entry.groupName}" not found as a system or custom role; skipping`,
                );
                return;
            }
            resolvedRole = customRole.roleUuid;
        }

        // Upsert (non-destructive): add if absent, update if role differs.
        const existingAccess =
            await this.rolesModel.getGroupProjectAccess(projectUuid);
        const existing = existingAccess.find((a) => a.groupUuid === group.uuid);

        if (!existing) {
            await this.groupsModel.addProjectAccess({
                groupUuid: group.uuid,
                projectUuid,
                role: resolvedRole,
            });
            this.logger.info(
                `Update instance: Added "${entry.role}" access for group "${entry.groupName}" on project ${projectUuid}`,
            );
        } else if (existing.roleUuid !== resolvedRole) {
            await this.groupsModel.updateProjectAccess(
                { groupUuid: group.uuid, projectUuid },
                isSystemRole(resolvedRole)
                    ? { role: resolvedRole, role_uuid: null }
                    : {
                          role: ProjectMemberRole.VIEWER,
                          role_uuid: resolvedRole,
                      },
            );
            this.logger.info(
                `Update instance: Updated group "${entry.groupName}" access on project ${projectUuid} to "${entry.role}"`,
            );
        }
    }

    /**
     * LD_SETUP_ANALYTICS_PROJECT: make sure the usage analytics project exists.
     * A failure is logged, not thrown: analytics must not stop the instance
     * from starting, and the next restart tries again.
     */
    private async ensureAnalyticsProject(
        config: NonNullable<LightdashConfig['updateSetup']>,
    ) {
        if (!config.analyticsProject) return;
        if (!this.analyticsProjectService) {
            this.logger.error(
                `Update instance: LD_SETUP_ANALYTICS_PROJECT is set but usage analytics is not available on this instance`,
            );
            return;
        }
        try {
            const organizationUuid = await this.getSingleOrg();
            // Only create: updates to an existing project's managed content
            // are left to the nightly sync, so restarts stay fast.
            const existing = (
                await this.projectModel.getAllByOrganizationUuid(
                    organizationUuid,
                )
            ).find((project) => project.provisioningSource === 'analytics');
            if (existing) {
                this.logger.info(
                    `Update instance: Usage analytics project ${existing.projectUuid} already exists, skipping`,
                );
                return;
            }
            // The setup admin stays pending until their first login, so prefer
            // them by email; otherwise act as an active organization admin.
            const adminEmail = config.organization?.admin?.email;
            const setupAdmin = adminEmail
                ? await this.userModel.findSessionUserByPrimaryEmail(adminEmail)
                : undefined;
            const { projectUuid, created } =
                setupAdmin?.organizationUuid === organizationUuid
                    ? await this.analyticsProjectService.ensure(setupAdmin)
                    : await this.analyticsProjectService.ensureForOrganization(
                          organizationUuid,
                      );
            this.logger.info(
                `Update instance: Usage analytics project ${projectUuid} ${
                    created ? 'created' : 'already exists'
                }`,
            );
        } catch (e) {
            this.logger.error(
                `Update instance: Failed to provision the usage analytics project (LD_SETUP_ANALYTICS_PROJECT): ${getErrorMessage(
                    e,
                )}`,
            );
        }
    }

    async updateInstanceConfiguration() {
        const config = this.lightdashConfig.updateSetup;
        if (!config) {
            this.logger.debug(
                `Update instance: No update setup config found, skipping`,
            );
            return;
        }

        await this.updateApiKeyForAdmin(config);

        await this.updateServiceAccountForAdmin(config);

        if (config.projects) {
            // LD_SETUP_PROJECTS: sync project configs by name (embed handled per-project)
            await this.updateMultipleProjectsConfiguration(config.projects);
        } else {
            // Legacy single-project env vars (LD_SETUP_PROJECT_*)
            await this.updateProjectConfiguration(config);
            await this.updateEmbedSettingsForInstance(config);
        }

        await this.updateOrganizationDefaultRole(config);

        await this.updateUserAttributesConfiguration(config);

        await this.updateGroupProjectAccessConfiguration(config);

        await this.ensureAnalyticsProject(config);
    }
}
