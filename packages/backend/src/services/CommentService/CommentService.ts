import { subject } from '@casl/ability';
import {
    Comment,
    DashboardDAO,
    ForbiddenError,
    InvalidUser,
    NotificationCategory,
    notificationEventKeySchema,
    SessionUser,
    type UUID,
} from '@lightdash/common';
import * as Sentry from '@sentry/node';
import { LightdashAnalytics } from '../../analytics/LightdashAnalytics';
import { LightdashConfig } from '../../config/parseConfig';
import { CommentModel } from '../../models/CommentModel/CommentModel';
import { DashboardModel } from '../../models/DashboardModel/DashboardModel';
import { NotificationsModel } from '../../models/NotificationsModel/NotificationsModel';
import { UserModel } from '../../models/UserModel';
import { BaseService } from '../BaseService';
import type { NotificationsService } from '../NotificationsService/NotificationsService';
import type { SpacePermissionService } from '../SpaceService/SpacePermissionService';

type CommentServiceArguments = {
    lightdashConfig: LightdashConfig;
    analytics: LightdashAnalytics;
    dashboardModel: DashboardModel;
    commentModel: CommentModel;
    notificationsModel: NotificationsModel;
    notificationsService: Pick<NotificationsService, 'raise'>;
    userModel: UserModel;
    spacePermissionService: SpacePermissionService;
};

export class CommentService extends BaseService {
    lightdashConfig: LightdashConfig;

    analytics: LightdashAnalytics;

    dashboardModel: DashboardModel;

    commentModel: CommentModel;

    notificationsModel: NotificationsModel;

    notificationsService: CommentServiceArguments['notificationsService'];

    userModel: UserModel;

    spacePermissionService: SpacePermissionService;

    constructor({
        lightdashConfig,
        analytics,
        dashboardModel,
        commentModel,
        notificationsModel,
        notificationsService,
        userModel,
        spacePermissionService,
    }: CommentServiceArguments) {
        super();
        this.lightdashConfig = lightdashConfig;
        this.analytics = analytics;
        this.dashboardModel = dashboardModel;
        this.commentModel = commentModel;
        this.notificationsModel = notificationsModel;
        this.notificationsService = notificationsService;
        this.userModel = userModel;
        this.spacePermissionService = spacePermissionService;
    }

    async hasDashboardSpaceAccess(
        user: SessionUser,
        spaceUuid: string,
    ): Promise<boolean> {
        try {
            return await this.spacePermissionService.can(
                'view',
                user,
                spaceUuid,
            );
        } catch (e) {
            Sentry.captureException(e);
            console.error(e);
            return false;
        }
    }

    /** Does not cover the dashboard's space: check that too. */
    static canNonActorViewComments(
        user: SessionUser,
        {
            organizationUuid,
            projectUuid,
        }: { organizationUuid: UUID; projectUuid: UUID },
    ): boolean {
        // eslint-disable-next-line lightdash/no-direct-ability-check -- This user is not the actor, so the audit log must not record them as one
        return user.ability.can(
            'view',
            subject('DashboardComments', { organizationUuid, projectUuid }),
        );
    }

    private async canReadComments(
        userUuid: UUID,
        dashboard: DashboardDAO,
    ): Promise<boolean> {
        try {
            const user = await this.userModel.findSessionUserAndOrgByUuid(
                userUuid,
                dashboard.organizationUuid,
            );
            const canViewSpace =
                await this.spacePermissionService.canNonActorView(
                    user,
                    dashboard.spaceUuid,
                );
            return (
                CommentService.canNonActorViewComments(user, dashboard) &&
                canViewSpace
            );
        } catch (error) {
            if (error instanceof InvalidUser) return false;
            throw error;
        }
    }

    private throwIfDisabled() {
        if (!this.lightdashConfig.dashboardComments.enabled)
            throw new ForbiddenError('Feature not enabled');
    }

    private async createCommentNotification({
        userUuid,
        comment,
        dashboard,
        dashboardTileUuid,
    }: {
        userUuid: string;
        comment: Comment;
        dashboard: DashboardDAO;
        dashboardTileUuid: string;
    }) {
        const commentingUsersInTile =
            await this.commentModel.findUsersThatCommentedInDashboardTile(
                dashboardTileUuid,
            );

        const taggedUsers = comment.mentions.map((mention) => ({
            userUuid: mention,
            tagged: true,
        }));

        const commentingUsers = commentingUsersInTile
            // Filter out users that have just been tagged to avoid duplicate notifications
            .filter((u) => !taggedUsers.some((t) => t.userUuid === u.userUuid))
            .map((user) => ({
                userUuid: user.userUuid,
                tagged: false,
            }));

        const usersToNotify = [...taggedUsers, ...commentingUsers];

        if (usersToNotify.length === 0) return;

        const dashboardTile = dashboard.tiles.find(
            (t) => t.uuid === dashboardTileUuid,
        );

        if (!dashboardTile) return;

        const commentAuthor =
            await this.userModel.getUserDetailsByUuid(userUuid);

        await this.notificationsModel.createDashboardCommentNotification({
            userUuid,
            commentAuthor,
            comment,
            usersToNotify,
            dashboard,
            dashboardTile,
        });
    }

    async createComment(
        user: SessionUser,
        dashboardUuid: string,
        dashboardTileUuid: string,
        text: string,
        unsafeTextHtml: string,
        replyTo: string | null,
        mentions: string[],
    ): Promise<string> {
        this.throwIfDisabled();

        const dashboard =
            await this.dashboardModel.getByIdOrSlug(dashboardUuid);

        const auditedAbility = this.createAuditedAbility(user);
        if (
            auditedAbility.cannot(
                'create',
                subject('DashboardComments', {
                    organizationUuid: dashboard.organizationUuid,
                    projectUuid: dashboard.projectUuid,
                    metadata: { dashboardName: dashboard.name },
                }),
            )
        ) {
            throw new ForbiddenError();
        }

        if (!(await this.hasDashboardSpaceAccess(user, dashboard.spaceUuid))) {
            throw new ForbiddenError(
                "You don't have access to the space this dashboard belongs to",
            );
        }

        const mentionAccess = await Promise.all(
            mentions.map((userUuid) =>
                this.canReadComments(userUuid, dashboard),
            ),
        );
        const allowedMentions = mentions.filter((_, i) => mentionAccess[i]);

        this.analytics.track({
            event: 'comment.created',
            userId: user.userUuid,
            properties: {
                dashboardUuid,
                dashboardTileUuid,
                isReply: !!replyTo,
                hasMention: mentions.length > 0,
            },
        });

        const comment = await this.commentModel.createComment(
            dashboardUuid,
            dashboardTileUuid,
            text,
            unsafeTextHtml,
            replyTo,
            user,
            allowedMentions,
        );

        if (!comment) {
            throw new Error('Failed to create comment');
        }

        await this.createCommentNotification({
            userUuid: user.userUuid,
            comment,
            dashboard,
            dashboardTileUuid,
        });

        await this.notificationsService.raise({
            category: NotificationCategory.COMMENTS,
            type: 'created',
            eventKey: notificationEventKeySchema.parse(comment.commentId),
            organizationUuid: dashboard.organizationUuid,
            projectUuid: dashboard.projectUuid,
            actorUserUuid: user.userUuid,
            subject: {
                kind: 'dashboardTile',
                dashboardUuid: dashboard.uuid,
                dashboardTileUuid,
            },
            source: { commentUuid: comment.commentId },
            recipients: Object.fromEntries(
                comment.mentions.map((userUuid) => [userUuid, 'mention']),
            ),
        });

        return comment.commentId;
    }

    async findCommentsForDashboard(
        user: SessionUser,
        dashboardUuidOrSlug: string,
        options?: { projectUuid?: string; resolved?: boolean },
    ): Promise<Record<string, Comment[]>> {
        this.throwIfDisabled();

        const dashboard = await this.dashboardModel.getByIdOrSlug(
            dashboardUuidOrSlug,
            {
                projectUuid: options?.projectUuid,
            },
        );

        const auditedAbility = this.createAuditedAbility(user);
        if (
            auditedAbility.cannot(
                'view',
                subject('DashboardComments', {
                    organizationUuid: dashboard.organizationUuid,
                    projectUuid: dashboard.projectUuid,
                    metadata: { dashboardName: dashboard.name },
                }),
            )
        ) {
            throw new ForbiddenError();
        }

        if (!(await this.hasDashboardSpaceAccess(user, dashboard.spaceUuid))) {
            throw new ForbiddenError(
                "You don't have access to the space this dashboard belongs to",
            );
        }

        const canUserRemoveAnyComment = auditedAbility.can(
            'manage',
            subject('DashboardComments', {
                organizationUuid: dashboard.organizationUuid,
                projectUuid: dashboard.projectUuid,
                metadata: { dashboardName: dashboard.name },
            }),
        );

        return this.commentModel.findCommentsForDashboard(
            dashboard.uuid,
            user.userUuid,
            canUserRemoveAnyComment,
            options?.resolved ?? false,
        );
    }

    async resolveComment(
        user: SessionUser,
        dashboardUuid: string,
        commentId: string,
        resolved: boolean,
    ): Promise<void> {
        this.throwIfDisabled();

        const dashboard =
            await this.dashboardModel.getByIdOrSlug(dashboardUuid);
        const auditedAbility = this.createAuditedAbility(user);
        if (
            auditedAbility.cannot(
                'manage',
                subject('DashboardComments', {
                    organizationUuid: dashboard.organizationUuid,
                    projectUuid: dashboard.projectUuid,
                    metadata: { dashboardName: dashboard.name },
                }),
            )
        ) {
            throw new ForbiddenError();
        }

        if (!(await this.hasDashboardSpaceAccess(user, dashboard.spaceUuid))) {
            throw new ForbiddenError(
                "You don't have access to the space this dashboard belongs to",
            );
        }

        const comment = await this.commentModel.getComment(
            dashboard.uuid,
            commentId,
        );

        this.analytics.track({
            event: resolved ? 'comment.resolved' : 'comment.unresolved',
            userId: user.userUuid,
            properties: {
                isReply: !!comment.replyTo,
                dashboardTileUuid: comment.dashboardTileUuid,
                dashboardUuid,
                isOwner: comment.userUuid === user.userUuid,
                hasMention: comment.mentions.length > 0,
            },
        });

        return resolved
            ? this.commentModel.resolveComment(dashboard.uuid, commentId)
            : this.commentModel.unresolveComment(dashboard.uuid, commentId);
    }

    async deleteComment(
        user: SessionUser,
        dashboardUuid: string,
        commentId: string,
    ): Promise<void> {
        this.throwIfDisabled();

        const dashboard =
            await this.dashboardModel.getByIdOrSlug(dashboardUuid);

        if (!(await this.hasDashboardSpaceAccess(user, dashboard.spaceUuid))) {
            throw new ForbiddenError(
                "You don't have access to the space this dashboard belongs to",
            );
        }

        const auditedAbility = this.createAuditedAbility(user);
        const canRemoveAnyComment = auditedAbility.can(
            'manage',
            subject('DashboardComments', {
                organizationUuid: dashboard.organizationUuid,
                projectUuid: dashboard.projectUuid,
                metadata: { dashboardName: dashboard.name },
            }),
        );

        const comment = await this.commentModel.getComment(
            dashboard.uuid,
            commentId,
        );
        const isOwner = comment.userUuid === user.userUuid;

        if (!canRemoveAnyComment && !isOwner) {
            throw new ForbiddenError();
        }

        if (!canRemoveAnyComment && isOwner) {
            this.logBypassEvent(user, 'delete', {
                type: 'DashboardComments',
                organizationUuid: dashboard.organizationUuid,
                projectUuid: dashboard.projectUuid,
                metadata: { dashboardName: dashboard.name },
            });
        }

        await this.commentModel.deleteComment(dashboard.uuid, commentId);

        this.analytics.track({
            event: 'comment.deleted',
            userId: user.userUuid,
            properties: {
                isReply: !!comment.replyTo,
                dashboardTileUuid: comment.dashboardTileUuid,
                dashboardUuid,
                isOwner,
                hasMention: comment.mentions.length > 0,
            },
        });
    }
}
