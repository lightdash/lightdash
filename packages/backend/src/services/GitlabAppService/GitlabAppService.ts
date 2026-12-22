import { subject } from '@casl/ability';
import {
    AnyType,
    AuthorizationError,
    ForbiddenError,
    getErrorMessage,
    isUserWithOrg,
    MissingConfigError,
    NotFoundError,
    ParameterError,
    SessionUser,
} from '@lightdash/common';
import { SessionData } from 'express-session';
import { nanoid } from 'nanoid';
import { LightdashAnalytics } from '../../analytics/LightdashAnalytics';
import {
    exchangeCodeForToken,
    getGitlabAuthorizationUrl,
    getGitlabProjects,
    getGitlabUser,
    getOrRefreshToken,
    GITLAB_OAUTH_INSTANCE_URL,
    refreshGitlabToken,
} from '../../clients/gitlab/Gitlab';
import { LightdashConfig } from '../../config/parseConfig';
import { GitlabAppInstallationsModel } from '../../models/GitlabAppInstallations/GitlabAppInstallationsModel';
import { UserModel } from '../../models/UserModel';
import { BaseService } from '../BaseService';

type GitlabAppServiceArguments = {
    gitlabAppInstallationsModel: GitlabAppInstallationsModel;
    userModel: UserModel;
    lightdashConfig: LightdashConfig;
    analytics: LightdashAnalytics;
};

export class GitlabAppService extends BaseService {
    private readonly gitlabAppInstallationsModel: GitlabAppInstallationsModel;

    private readonly userModel: UserModel;

    private readonly lightdashConfig: LightdashConfig;

    private readonly analytics: LightdashAnalytics;

    constructor(args: GitlabAppServiceArguments) {
        super();
        this.gitlabAppInstallationsModel = args.gitlabAppInstallationsModel;
        this.userModel = args.userModel;
        this.lightdashConfig = args.lightdashConfig;
        this.analytics = args.analytics;
    }

    async installRedirect(user: SessionUser) {
        this.canManageOrg(user);

        this.analytics.track({
            event: 'gitlab_install.started',
            userId: user.userUuid,
            properties: {
                organizationId: user.organizationUuid!,
                gitlabInstanceUrl: GITLAB_OAUTH_INSTANCE_URL,
            },
        });

        const returnToUrl = new URL(
            '/generalSettings/integrations',
            this.lightdashConfig.siteUrl,
        );
        const randomID = nanoid().replace('_', ''); // we use _ as separator, don't allow this character on the nanoid
        const subdomain =
            this.lightdashConfig.gitlab.redirectDomain || 'default';
        const state = `${subdomain}_${randomID}`;

        const redirectUri = new URL(
            '/api/v1/gitlab/oauth/callback',
            this.lightdashConfig.siteUrl,
        ).href;

        const { clientId } = this.lightdashConfig.gitlab;
        if (!clientId) {
            throw new MissingConfigError('GitLab client ID not configured');
        }

        const installUrl = getGitlabAuthorizationUrl(
            clientId,
            redirectUri,
            state,
        );

        return {
            installUrl,
            returnToUrl: returnToUrl.href,
            state,
            inviteCode: user.userUuid,
        };
    }

    async installCallback(
        user: SessionUser,
        oauth: SessionData['oauth'],
        code?: string,
        state?: string,
    ) {
        this.canManageOrg(user);

        try {
            if (!state || state !== oauth?.state) {
                throw new AuthorizationError('State does not match');
            }

            const userUuid = oauth.inviteCode;
            if (!userUuid) {
                throw new ParameterError('User uuid not provided');
            }

            if (!code) {
                throw new ParameterError('Code not provided');
            }

            const { clientId, clientSecret } = this.lightdashConfig.gitlab;

            if (!clientId || !clientSecret) {
                throw new MissingConfigError(
                    'GitLab OAuth credentials not configured',
                );
            }

            const redirectUri = new URL(
                '/api/v1/gitlab/oauth/callback',
                this.lightdashConfig.siteUrl,
            ).href;

            const { token, refreshToken } = await exchangeCodeForToken(
                code,
                clientId,
                clientSecret,
                redirectUri,
            );

            // Get user info to use as installation ID
            const gitlabUser = await getGitlabUser(token);
            const installationId = gitlabUser.id.toString();

            await this.upsertInstallation(
                userUuid,
                installationId,
                token,
                refreshToken,
            );

            this.analytics.track({
                event: 'gitlab_install.completed',
                userId: user.userUuid,
                properties: {
                    organizationId: user.organizationUuid!,
                    gitlabInstanceUrl: GITLAB_OAUTH_INSTANCE_URL,
                },
            });

            const redirectUrl = new URL(oauth?.returnTo || '/');
            return redirectUrl.href;
        } catch (error) {
            this.analytics.track({
                event: 'gitlab_install.error',
                userId: user.userUuid,
                properties: {
                    organizationId: user.organizationUuid!,
                    error: getErrorMessage(error),
                },
            });
            throw error;
        }
    }

    private canManageOrg(user: SessionUser) {
        if (!isUserWithOrg(user)) {
            throw new Error('User is not part of an organization');
        }
        const auditedAbility = this.createAuditedAbility(user);
        if (
            !auditedAbility.can(
                'manage',
                subject('Organization', {
                    organizationUuid: user.organizationUuid,
                }),
            )
        ) {
            throw new ForbiddenError(
                'User does not have permission to manage organization',
            );
        }
    }

    async getInstallationId(user: SessionUser) {
        this.canManageOrg(user);

        return this.gitlabAppInstallationsModel.getInstallationId(
            user.organizationUuid!,
        );
    }

    async upsertInstallation(
        userUuid: string,
        installationId: string,
        token: string,
        refreshToken: string,
    ) {
        const user = await this.userModel.findSessionUserByUUID(userUuid);

        if (!user || !isUserWithOrg(user)) {
            throw new Error('User is not part of an organization');
        }
        this.canManageOrg(user);

        const currentInstallationId =
            await this.gitlabAppInstallationsModel.findInstallationId(
                user.organizationUuid,
            );
        if (currentInstallationId) {
            await this.gitlabAppInstallationsModel.updateInstallation(
                user,
                installationId,
                token,
                refreshToken,
            );
        } else {
            await this.gitlabAppInstallationsModel.createInstallation(
                user,
                installationId,
                token,
                refreshToken,
            );
        }
    }

    async deleteAppInstallation(user: SessionUser) {
        this.canManageOrg(user);

        await this.gitlabAppInstallationsModel.deleteInstallation(
            user.organizationUuid!,
        );

        this.analytics.track({
            event: 'gitlab_install.uninstalled',
            userId: user.userUuid,
            properties: {
                organizationId: user.organizationUuid!,
            },
        });
    }

    async getProjects(user: SessionUser) {
        this.canManageOrg(user);

        const installationId = await this.getInstallationId(user);

        if (installationId === undefined)
            throw new NotFoundError('Missing GitLab installation');

        try {
            const auth = await this.gitlabAppInstallationsModel.getAuth(
                user.organizationUuid!,
            );

            // Try to refresh token if needed
            const { token } = await this.getOrRefreshTokenInternal(
                auth.token,
                auth.refreshToken,
                user.organizationUuid!,
            );

            const projects = await getGitlabProjects(
                token,
                auth.gitlabInstanceUrl,
            );
            return projects.map((project: AnyType) => ({
                name: project.name,
                ownerLogin: project.nameWithNamespace.split('/')[0],
                fullName: project.nameWithNamespace,
                id: project.id,
                pathWithNamespace: project.pathWithNamespace,
                webUrl: project.webUrl,
                defaultBranch: project.defaultBranch,
            }));
        } catch (error) {
            console.error('GitLab api error', error);
            throw new MissingConfigError('Invalid GitLab integration config');
        }
    }

    private async getOrRefreshTokenInternal(
        token: string,
        refreshToken: string,
        organizationUuid: string,
    ) {
        const { clientId, clientSecret } = this.lightdashConfig.gitlab;

        if (!clientId || !clientSecret) {
            throw new MissingConfigError(
                'GitLab OAuth credentials not configured',
            );
        }

        // Use the new GitLab token validation from the client
        const newTokens = await getOrRefreshToken(
            token,
            refreshToken,
            clientId,
            clientSecret,
        );

        // Update stored tokens if they changed
        if (
            newTokens.token !== token ||
            newTokens.refreshToken !== refreshToken
        ) {
            this.logger.info('Updating GitLab tokens after refresh');
            await this.gitlabAppInstallationsModel.updateAuth(
                organizationUuid,
                newTokens.token,
                newTokens.refreshToken,
            );
        }

        return newTokens;
    }
}
