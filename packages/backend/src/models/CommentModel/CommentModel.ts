import {
    Comment,
    getUserAvatarUrl,
    isUserAvatarColorValue,
    LightdashUser,
    NotFoundError,
    sanitizeHtml,
} from '@lightdash/common';
import { Knex } from 'knex';
import {
    DashboardTileCommentsTableName,
    DbDashboardTileComments,
} from '../../database/entities/comments';
import {
    DashboardsTableName,
    DashboardTilesTableName,
    DashboardVersionsTableName,
} from '../../database/entities/dashboards';
import { SavedChartsTableName } from '../../database/entities/savedCharts';
import { UserAvatarsTableName } from '../../database/entities/userAvatars';
import { DbUser, UserTableName } from '../../database/entities/users';

type CommentModelArguments = {
    database: Knex;
};

export class CommentModel {
    private readonly database: Knex;

    constructor(args: CommentModelArguments) {
        this.database = args.database;
    }

    private getDashboardCommentExistsQuery(dashboardUuid: string) {
        return this.database
            .select(this.database.raw('1'))
            .from(DashboardTilesTableName)
            .join(
                DashboardVersionsTableName,
                `${DashboardVersionsTableName}.dashboard_version_id`,
                '=',
                `${DashboardTilesTableName}.dashboard_version_id`,
            )
            .join(
                DashboardsTableName,
                `${DashboardsTableName}.dashboard_id`,
                '=',
                `${DashboardVersionsTableName}.dashboard_id`,
            )
            .where(
                `${DashboardTilesTableName}.dashboard_tile_uuid`,
                '=',
                this.database.ref(
                    `${DashboardTileCommentsTableName}.dashboard_tile_uuid`,
                ),
            )
            .andWhere(`${DashboardsTableName}.dashboard_uuid`, dashboardUuid)
            .whereNull(`${DashboardsTableName}.deleted_at`);
    }

    private getCommentThreadQuery(dashboardUuid: string, commentId: string) {
        return this.database(DashboardTileCommentsTableName)
            .where((builder) => {
                void builder
                    .where('comment_id', commentId)
                    .orWhere('reply_to', commentId);
            })
            .whereExists(this.getDashboardCommentExistsQuery(dashboardUuid));
    }

    private static parseComments(
        commentsWithUsers: (DbDashboardTileComments &
            Pick<DbUser, 'first_name' | 'last_name'> & {
                avatar_gradient: string | null;
                avatar_content_hash: string | null;
            })[],
        userUuid?: string,
        canUserRemoveAnyComment?: boolean,
    ) {
        const commentsPerDashboardTile: Record<string, Comment[]> = {}; // Stores comments grouped by their dashboard_tile_uuid
        const allComments: Record<string, Comment> = {}; // Fast access lookup for parent comments
        const orphanReplies: Record<string, Comment[]> = {}; // Stores orphan replies keyed by their intended parent's commentId

        commentsWithUsers.forEach((comment) => {
            const uuid = comment.dashboard_tile_uuid;
            if (!commentsPerDashboardTile[uuid]) {
                commentsPerDashboardTile[uuid] = [];
            }

            const structuredComment: Comment = {
                commentId: comment.comment_id,
                text: comment.text,
                textHtml: comment.text_html,
                replyTo: comment.reply_to ?? undefined,
                user: {
                    name: `${comment.first_name} ${comment.last_name}`,
                    userUuid: comment.user_uuid,
                    avatarUrl: comment.avatar_content_hash
                        ? getUserAvatarUrl(
                              comment.user_uuid,
                              comment.avatar_content_hash,
                          )
                        : null,
                    avatarGradient:
                        comment.avatar_gradient &&
                        isUserAvatarColorValue(comment.avatar_gradient)
                            ? comment.avatar_gradient
                            : null,
                },
                createdAt: comment.created_at,
                resolved: comment.resolved,
                replies: [],
                canRemove:
                    canUserRemoveAnyComment || comment.user_uuid === userUuid,
                mentions: comment.mentions,
            };

            // Directly attach to parent if it's a reply and the parent exists
            if (
                structuredComment.replyTo &&
                allComments[structuredComment.replyTo]
            ) {
                allComments[structuredComment.replyTo].replies?.push(
                    structuredComment,
                );
            } else {
                if (!structuredComment.replyTo) {
                    // For comments that are not replies, add them to the list
                    commentsPerDashboardTile[uuid].push(structuredComment);
                }
                // Store the comment for future reference
                allComments[structuredComment.commentId] = structuredComment;
            }

            // Add the orphan replies to their intended parent if it exists
            if (orphanReplies[structuredComment.commentId]) {
                orphanReplies[structuredComment.commentId].forEach(
                    (orphanReply) => {
                        structuredComment.replies?.push(orphanReply);
                    },
                );

                delete orphanReplies[structuredComment.commentId];
            }

            // If the comment that this reply is intended for doesn't exist yet, store it as an orphan
            if (
                structuredComment.replyTo &&
                !allComments[structuredComment.replyTo]
            ) {
                if (!orphanReplies[structuredComment.replyTo]) {
                    orphanReplies[structuredComment.replyTo] = [];
                }
                orphanReplies[structuredComment.replyTo].push(
                    structuredComment,
                );
            }
        });

        return commentsPerDashboardTile;
    }

    private async checkDashboardTileExistsInDashboard(
        dashboardUuid: string,
        dashboardTileUuid: string,
    ) {
        // NOTE: ensure that this dashboard actually contains the tile, since tile uuids might not be unique across dashboards
        const dashboardTile = await this.database(DashboardTilesTableName)
            .join(
                DashboardVersionsTableName,
                `${DashboardVersionsTableName}.dashboard_version_id`,
                '=',
                `${DashboardTilesTableName}.dashboard_version_id`,
            )
            .join(DashboardsTableName, function nonDeletedDashboardJoin() {
                this.on(
                    `${DashboardsTableName}.dashboard_id`,
                    '=',
                    `${DashboardVersionsTableName}.dashboard_id`,
                ).andOnNull(`${DashboardsTableName}.deleted_at`);
            })
            .leftJoin(
                'dashboard_tile_charts',
                'dashboard_tile_charts.dashboard_tile_uuid',
                'dashboard_tiles.dashboard_tile_uuid',
            )
            .leftJoin(SavedChartsTableName, function nonDeletedChartJoin() {
                this.on(
                    `${SavedChartsTableName}.saved_query_id`,
                    '=',
                    'dashboard_tile_charts.saved_chart_id',
                ).andOnNull(`${SavedChartsTableName}.deleted_at`);
            })
            .where(`${DashboardsTableName}.dashboard_uuid`, dashboardUuid)
            .andWhere(
                `${DashboardTilesTableName}.dashboard_tile_uuid`,
                dashboardTileUuid,
            )
            .select(
                `${DashboardTilesTableName}.dashboard_tile_uuid`,
                `${SavedChartsTableName}.saved_query_uuid`,
            )
            .first();

        if (!dashboardTile) {
            throw new NotFoundError('Dashboard tile not found for dashboard');
        }
        return { savedChartUuid: dashboardTile.saved_query_uuid };
    }

    async createComment(
        dashboardUuid: string,
        dashboardTileUuid: string,
        text: string,
        unsafeTextHtml: string,
        replyTo: string | null,
        user: LightdashUser,
        mentions: string[],
    ): Promise<Comment> {
        const { savedChartUuid } =
            await this.checkDashboardTileExistsInDashboard(
                dashboardUuid,
                dashboardTileUuid,
            );
        const [comment] = await this.database(DashboardTileCommentsTableName)
            .insert({
                text,
                text_html: sanitizeHtml(unsafeTextHtml),
                dashboard_tile_uuid: dashboardTileUuid,
                reply_to: replyTo ?? null,
                user_uuid: user.userUuid,
                saved_chart_uuid: savedChartUuid ?? null,
                mentions,
            })
            .returning('*');

        return {
            commentId: comment.comment_id,
            text: comment.text,
            textHtml: comment.text_html,
            replyTo: comment.reply_to ?? undefined,
            user: {
                name: `${user.firstName} ${user.lastName}`,
                userUuid: user.userUuid,
                avatarUrl: user.avatarUrl,
                avatarGradient: user.avatarGradient,
            },
            createdAt: comment.created_at,
            resolved: comment.resolved,
            replies: [],
            canRemove: true,
            mentions: comment.mentions,
        };
    }

    async findCommentsForDashboard(
        dashboardUuid: string,
        userUuid: string,
        canUserRemoveAnyComment: boolean,
        resolved: boolean,
    ): Promise<Record<string, Comment[]>> {
        const dashboard = await this.database(DashboardsTableName)
            .leftJoin(
                DashboardVersionsTableName,
                `${DashboardsTableName}.dashboard_id`,
                `${DashboardVersionsTableName}.dashboard_id`,
            )
            .where('dashboard_uuid', dashboardUuid)
            .whereNull(`${DashboardsTableName}.deleted_at`)
            .orderBy(`${DashboardVersionsTableName}.created_at`, 'desc')
            .limit(1)
            .first();

        if (dashboard === undefined)
            throw new NotFoundError('Dashboard not found');

        const tiles = await this.database(DashboardTilesTableName)
            .select('dashboard_tile_uuid')
            .where('dashboard_version_id', dashboard.dashboard_version_id);
        const tileUuids = tiles.map((tile) => tile.dashboard_tile_uuid);

        const commentsWithUsers = await this.database(
            DashboardTileCommentsTableName,
        )
            .leftJoin(
                UserTableName,
                `${DashboardTileCommentsTableName}.user_uuid`,
                '=',
                `${UserTableName}.user_uuid`,
            )
            .leftJoin(
                UserAvatarsTableName,
                `${DashboardTileCommentsTableName}.user_uuid`,
                '=',
                `${UserAvatarsTableName}.user_uuid`,
            )
            .select(
                `${DashboardTileCommentsTableName}.*`,
                `${UserTableName}.first_name`,
                `${UserTableName}.last_name`,
                `${UserTableName}.avatar_gradient`,
                `${UserAvatarsTableName}.content_hash as avatar_content_hash`,
                `${DashboardTileCommentsTableName}.dashboard_tile_uuid`,
            )
            .whereIn(
                `${DashboardTileCommentsTableName}.dashboard_tile_uuid`,
                tileUuids,
            )
            .andWhere(`${DashboardTileCommentsTableName}.resolved`, resolved)
            .orderBy(`${DashboardTileCommentsTableName}.created_at`, 'asc');

        return CommentModel.parseComments(
            commentsWithUsers,
            userUuid,
            canUserRemoveAnyComment,
        );
    }

    async findUsersThatCommentedInDashboardTile(
        dashboardTileUuid: string,
    ): Promise<Pick<LightdashUser, 'userUuid'>[]> {
        const usersThatCommentedInDashboardTile = await this.database(
            DashboardTileCommentsTableName,
        )
            .distinct('user_uuid')
            .where('dashboard_tile_uuid', dashboardTileUuid);

        return usersThatCommentedInDashboardTile.map((comment) => ({
            userUuid: comment.user_uuid,
        }));
    }

    async resolveComment(
        dashboardUuid: string,
        commentId: string,
    ): Promise<void> {
        await this.getCommentThreadQuery(dashboardUuid, commentId).update({
            resolved: true,
        });
    }

    async unresolveComment(
        dashboardUuid: string,
        commentId: string,
    ): Promise<void> {
        await this.getCommentThreadQuery(dashboardUuid, commentId).update({
            resolved: false,
        });
    }

    async getComment(dashboardUuid: string, commentId: string) {
        const result = await this.database(DashboardTileCommentsTableName)
            .select(
                'user_uuid',
                'dashboard_tile_uuid',
                'reply_to',
                'mentions',
                'text',
            )
            .where('comment_id', commentId)
            .whereExists(this.getDashboardCommentExistsQuery(dashboardUuid))
            .first();

        if (result === undefined) throw new NotFoundError('Comment not found');

        return {
            userUuid: result.user_uuid,
            dashboardTileUuid: result.dashboard_tile_uuid,
            replyTo: result.reply_to,
            mentions: result.mentions,
            text: result.text,
        };
    }

    async deleteComment(
        dashboardUuid: string,
        commentId: string,
    ): Promise<void> {
        await this.getCommentThreadQuery(dashboardUuid, commentId).delete();
    }
}
