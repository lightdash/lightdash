import {
    assertUnreachable,
    ContentReviewNotificationEvent,
    ContentReviewRequestType,
    EE_SCHEDULER_TASKS,
    getContentReviewRequestPath,
    getContentReviewSpaceUuid,
    type ContentReviewRequestListItem,
    type ContentReviewSettings,
    type NotificationContentReview,
} from '@lightdash/common';
import { type DirectAccessModel } from '../../../models/DirectAccessModel';
import { type GroupsModel } from '../../../models/GroupsModel';
import { type NotificationsModel } from '../../../models/NotificationsModel/NotificationsModel';
import { type SchedulerClient } from '../../../scheduler/SchedulerClient';
import { BaseService } from '../../../services/BaseService';
import { type SpacePermissionService } from '../../../services/SpaceService/SpacePermissionService';
import { resolveSpaceReviewerUserUuids } from '../ContentReviewRequestService/resolveSpaceReviewerUserUuids';

type ContentReviewNotificationServiceArguments = {
    directAccessModel: DirectAccessModel;
    groupsModel: GroupsModel;
    notificationsModel: NotificationsModel;
    schedulerClient: SchedulerClient;
    spacePermissionService: SpacePermissionService;
};

type DispatchArgs = {
    item: ContentReviewRequestListItem;
    event: ContentReviewNotificationEvent;
    recipientUserUuids: string[];
    organizationUuid: string;
    actorUserUuid: string;
};

const requesterName = (item: ContentReviewRequestListItem): string =>
    `${item.requestedBy.firstName} ${item.requestedBy.lastName}`.trim();

const buildPromoteMessage = (
    item: ContentReviewRequestListItem,
    event: ContentReviewNotificationEvent,
    contentName: string,
): string => {
    const targetSpaceName = item.targetSpaceName ?? 'a shared space';
    switch (event) {
        case ContentReviewNotificationEvent.SUBMITTED:
            return `${requesterName(item)} asked for "${contentName}" to be reviewed for ${targetSpaceName}`;
        case ContentReviewNotificationEvent.APPROVED:
            return item.verifiedOnApprove
                ? `"${contentName}" was approved, moved to ${targetSpaceName} and verified`
                : `"${contentName}" was approved and moved to ${targetSpaceName}`;
        case ContentReviewNotificationEvent.REJECTED:
            return `"${contentName}" was not approved for ${targetSpaceName}`;
        default:
            return assertUnreachable(
                event,
                'Unknown content review notification event',
            );
    }
};

const buildVerifyInPlaceMessage = (
    item: ContentReviewRequestListItem,
    event: ContentReviewNotificationEvent,
    contentName: string,
): string => {
    const spaceName = item.sourceSpaceName ?? 'its space';
    switch (event) {
        case ContentReviewNotificationEvent.SUBMITTED:
            return `${requesterName(item)} asked for "${contentName}" in ${spaceName} to be verified`;
        case ContentReviewNotificationEvent.APPROVED:
            return `"${contentName}" was approved and verified in ${spaceName}`;
        case ContentReviewNotificationEvent.REJECTED:
            return `"${contentName}" was not approved for verification in ${spaceName}`;
        default:
            return assertUnreachable(
                event,
                'Unknown content review notification event',
            );
    }
};

const buildVerifyAndMoveMessage = (
    item: ContentReviewRequestListItem,
    event: ContentReviewNotificationEvent,
    contentName: string,
): string => {
    const sourceSpaceName = item.sourceSpaceName ?? 'its space';
    const targetSpaceName = item.targetSpaceName ?? 'another space';
    switch (event) {
        case ContentReviewNotificationEvent.SUBMITTED:
            return `${requesterName(item)} asked for "${contentName}" in ${sourceSpaceName} to be verified and moved to ${targetSpaceName}`;
        case ContentReviewNotificationEvent.APPROVED:
            return `"${contentName}" was approved, verified and moved to ${targetSpaceName}`;
        case ContentReviewNotificationEvent.REJECTED:
            return `"${contentName}" was not approved for verification and stays in ${sourceSpaceName}`;
        default:
            return assertUnreachable(
                event,
                'Unknown content review notification event',
            );
    }
};

export const buildContentReviewNotificationMessage = (
    item: ContentReviewRequestListItem,
    event: ContentReviewNotificationEvent,
): string => {
    const contentName = item.content?.name ?? 'Deleted content';
    switch (item.requestType) {
        case ContentReviewRequestType.PROMOTE:
            return buildPromoteMessage(item, event, contentName);
        case ContentReviewRequestType.VERIFY_IN_PLACE:
            return buildVerifyInPlaceMessage(item, event, contentName);
        case ContentReviewRequestType.VERIFY_AND_MOVE:
            return buildVerifyAndMoveMessage(item, event, contentName);
        default:
            return assertUnreachable(
                item.requestType,
                'Unknown review request type',
            );
    }
};

export class ContentReviewNotificationService extends BaseService {
    private readonly directAccessModel: DirectAccessModel;

    private readonly groupsModel: GroupsModel;

    private readonly notificationsModel: NotificationsModel;

    private readonly schedulerClient: SchedulerClient;

    private readonly spacePermissionService: SpacePermissionService;

    constructor(args: ContentReviewNotificationServiceArguments) {
        super({ serviceName: 'ContentReviewNotificationService' });
        this.directAccessModel = args.directAccessModel;
        this.groupsModel = args.groupsModel;
        this.notificationsModel = args.notificationsModel;
        this.schedulerClient = args.schedulerClient;
        this.spacePermissionService = args.spacePermissionService;
    }

    // Mirrors the grant routing: the reviewer group, or whoever can edit the
    // review space, never the requester
    async resolveReviewerUserUuids({
        settings,
        reviewSpaceUuid,
        requesterUuid,
        organizationUuid,
        projectUuid,
    }: {
        settings: ContentReviewSettings;
        reviewSpaceUuid: string;
        requesterUuid: string;
        organizationUuid: string;
        projectUuid: string;
    }): Promise<string[]> {
        if (settings.reviewerGroupUuid !== null) {
            const { data: members } = await this.groupsModel.findGroupMembers({
                organizationUuid,
                groupUuids: [settings.reviewerGroupUuid],
            });
            return [
                ...new Set(
                    members
                        .map((member) => member.userUuid)
                        .filter((uuid) => uuid !== requesterUuid),
                ),
            ];
        }
        return resolveSpaceReviewerUserUuids({
            spacePermissionService: this.spacePermissionService,
            directAccessModel: this.directAccessModel,
            organizationUuid,
            projectUuid,
            spaceUuid: reviewSpaceUuid,
            requesterUuid,
        });
    }

    async notifySubmitted({
        item,
        settings,
        organizationUuid,
    }: {
        item: ContentReviewRequestListItem;
        settings: ContentReviewSettings;
        organizationUuid: string;
    }): Promise<void> {
        const reviewSpaceUuid = getContentReviewSpaceUuid(item);
        if (reviewSpaceUuid === null) return;
        const recipientUserUuids = await this.resolveReviewerUserUuids({
            settings,
            reviewSpaceUuid,
            requesterUuid: item.requestedBy.userUuid,
            organizationUuid,
            projectUuid: item.projectUuid,
        });
        await this.dispatch({
            item,
            event: ContentReviewNotificationEvent.SUBMITTED,
            recipientUserUuids,
            organizationUuid,
            actorUserUuid: item.requestedBy.userUuid,
        });
    }

    async notifyDecided({
        item,
        event,
        organizationUuid,
        actorUserUuid,
    }: {
        item: ContentReviewRequestListItem;
        event:
            | ContentReviewNotificationEvent.APPROVED
            | ContentReviewNotificationEvent.REJECTED;
        organizationUuid: string;
        actorUserUuid: string;
    }): Promise<void> {
        await this.dispatch({
            item,
            event,
            recipientUserUuids: [item.requestedBy.userUuid],
            organizationUuid,
            actorUserUuid,
        });
    }

    private async dispatch({
        item,
        event,
        recipientUserUuids,
        organizationUuid,
        actorUserUuid,
    }: DispatchArgs): Promise<void> {
        const metadata: NotificationContentReview['metadata'] = {
            requestUuid: item.uuid,
            projectUuid: item.projectUuid,
            contentType: item.contentType,
            contentUuid: item.contentUuid,
            contentName: item.content?.name ?? 'Deleted content',
            targetSpaceName: item.targetSpaceName ?? '',
            requesterName: requesterName(item),
            event,
        };
        await this.notificationsModel.createContentReviewNotifications({
            recipients: recipientUserUuids.map((userUuid) => ({ userUuid })),
            metadata,
            message: buildContentReviewNotificationMessage(item, event),
            url: getContentReviewRequestPath(item.projectUuid, item.uuid),
        });
        await this.schedulerClient.scheduleTask(
            EE_SCHEDULER_TASKS.SEND_CONTENT_REVIEW_NOTIFICATION,
            {
                organizationUuid,
                projectUuid: item.projectUuid,
                requestUuid: item.uuid,
                event,
                recipientUserUuids,
                userUuid: actorUserUuid,
            },
        );
    }
}
