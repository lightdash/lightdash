import {
    ContentReviewContentType,
    ContentReviewNotificationEvent,
    ContentReviewRequestStatus,
    ContentReviewRequestType,
    EE_SCHEDULER_TASKS,
    SpaceMemberRole,
    type ContentReviewRequestListItem,
    type ContentReviewSettings,
} from '@lightdash/common';
import { type DirectAccessModel } from '../../../models/DirectAccessModel';
import { type GroupsModel } from '../../../models/GroupsModel';
import { type NotificationsModel } from '../../../models/NotificationsModel/NotificationsModel';
import { type SchedulerClient } from '../../../scheduler/SchedulerClient';
import { type SpacePermissionService } from '../../../services/SpaceService/SpacePermissionService';
import {
    buildContentReviewNotificationMessage,
    ContentReviewNotificationService,
} from './ContentReviewNotificationService';

const ORG = 'org-uuid';
const PROJECT = 'project-uuid';
const REQUESTER = 'requester-uuid';
const EDITOR = 'editor-uuid';
const ADMIN = 'admin-uuid';

const item: ContentReviewRequestListItem = {
    uuid: 'request-uuid',
    projectUuid: PROJECT,
    contentType: ContentReviewContentType.CHART,
    contentUuid: 'chart-uuid',
    requestType: ContentReviewRequestType.PROMOTE,
    sourceSpaceUuid: 'personal-space',
    targetSpaceUuid: 'shared-space',
    requestedBy: {
        userUuid: REQUESTER,
        firstName: 'Ada',
        lastName: 'Lovelace',
    },
    requestNote: 'Useful for the weekly review',
    similarContent: [],
    status: ContentReviewRequestStatus.PENDING,
    reviewedBy: null,
    reviewedAt: null,
    reviewNote: null,
    verifiedOnApprove: null,
    movedContent: [],
    grantedPrincipals: [],
    createdAt: new Date(),
    updatedAt: new Date(),
    content: { name: 'Weekly revenue', slug: 'weekly-revenue' },
    sourceSpaceName: 'Personal',
    targetSpaceName: 'Finance',
};

const inPlaceItem: ContentReviewRequestListItem = {
    ...item,
    requestType: ContentReviewRequestType.VERIFY_IN_PLACE,
    sourceSpaceUuid: 'shared-space',
    targetSpaceUuid: null,
    sourceSpaceName: 'Finance',
    targetSpaceName: null,
};

const settings: ContentReviewSettings = {
    projectUuid: PROJECT,
    reviewerGroupUuid: null,
    verifyOnApproveDefault: true,
    slackChannelId: null,
};

const buildService = () => {
    const directAccessModel = {
        listUsers: vi
            .fn()
            .mockResolvedValue([
                { userUuid: EDITOR },
                { userUuid: ADMIN },
                { userUuid: 'viewer-uuid' },
                { userUuid: REQUESTER },
            ]),
    };
    const groupsModel = {
        findGroupMembers: vi.fn().mockResolvedValue({
            data: [{ userUuid: ADMIN }, { userUuid: REQUESTER }],
        }),
    };
    const notificationsModel = {
        createContentReviewNotifications: vi.fn().mockResolvedValue(undefined),
    };
    const schedulerClient = {
        scheduleTask: vi.fn().mockResolvedValue(undefined),
    };
    const spacePermissionService = {
        getPaginatedSpaceAccess: vi.fn().mockResolvedValue({
            data: [
                { userUuid: EDITOR, role: SpaceMemberRole.EDITOR },
                { userUuid: ADMIN, role: SpaceMemberRole.ADMIN },
                { userUuid: 'viewer-uuid', role: SpaceMemberRole.VIEWER },
                { userUuid: REQUESTER, role: SpaceMemberRole.ADMIN },
            ],
        }),
    };
    const service = new ContentReviewNotificationService({
        directAccessModel: directAccessModel as unknown as DirectAccessModel,
        groupsModel: groupsModel as unknown as GroupsModel,
        notificationsModel: notificationsModel as unknown as NotificationsModel,
        schedulerClient: schedulerClient as unknown as SchedulerClient,
        spacePermissionService:
            spacePermissionService as unknown as SpacePermissionService,
    });
    return {
        service,
        directAccessModel,
        groupsModel,
        notificationsModel,
        schedulerClient,
        spacePermissionService,
    };
};

describe('ContentReviewNotificationService', () => {
    test('submitted notifies target-space editors and admins, not the requester', async () => {
        const { service, notificationsModel, schedulerClient } = buildService();

        await service.notifySubmitted({
            item,
            settings,
            organizationUuid: ORG,
        });

        expect(
            notificationsModel.createContentReviewNotifications,
        ).toHaveBeenCalledWith(
            expect.objectContaining({
                recipients: [{ userUuid: EDITOR }, { userUuid: ADMIN }],
                message:
                    'Ada Lovelace asked for "Weekly revenue" to be reviewed for Finance',
                url: '/projects/project-uuid/review-requests/request-uuid',
                metadata: expect.objectContaining({
                    requestUuid: 'request-uuid',
                    event: ContentReviewNotificationEvent.SUBMITTED,
                    requesterName: 'Ada Lovelace',
                }),
            }),
        );
        expect(schedulerClient.scheduleTask).toHaveBeenCalledWith(
            EE_SCHEDULER_TASKS.SEND_CONTENT_REVIEW_NOTIFICATION,
            {
                organizationUuid: ORG,
                projectUuid: PROJECT,
                requestUuid: 'request-uuid',
                event: ContentReviewNotificationEvent.SUBMITTED,
                recipientUserUuids: [EDITOR, ADMIN],
                userUuid: REQUESTER,
            },
        );
    });

    test('submitted in place notifies editors of the content space', async () => {
        const { service, notificationsModel, spacePermissionService } =
            buildService();

        await service.notifySubmitted({
            item: inPlaceItem,
            settings,
            organizationUuid: ORG,
        });

        expect(
            spacePermissionService.getPaginatedSpaceAccess,
        ).toHaveBeenCalledWith('shared-space', {});
        expect(
            notificationsModel.createContentReviewNotifications,
        ).toHaveBeenCalledWith(
            expect.objectContaining({
                recipients: [{ userUuid: EDITOR }, { userUuid: ADMIN }],
                message:
                    'Ada Lovelace asked for "Weekly revenue" in Finance to be verified',
                // Nothing moves, so the metadata names no target
                metadata: expect.objectContaining({
                    targetSpaceName: '',
                }),
            }),
        );
    });

    test('submitted does not notify space admins who cannot receive a grant', async () => {
        const { service, directAccessModel, schedulerClient } = buildService();
        directAccessModel.listUsers.mockResolvedValue([
            { userUuid: EDITOR },
            { userUuid: REQUESTER },
        ]);

        await service.notifySubmitted({
            item,
            settings,
            organizationUuid: ORG,
        });

        expect(schedulerClient.scheduleTask).toHaveBeenCalledWith(
            EE_SCHEDULER_TASKS.SEND_CONTENT_REVIEW_NOTIFICATION,
            expect.objectContaining({ recipientUserUuids: [EDITOR] }),
        );
    });

    test('submitted notifies the reviewer group when configured', async () => {
        const { service, groupsModel, schedulerClient } = buildService();

        await service.notifySubmitted({
            item,
            settings: { ...settings, reviewerGroupUuid: 'group-uuid' },
            organizationUuid: ORG,
        });

        expect(groupsModel.findGroupMembers).toHaveBeenCalledWith({
            organizationUuid: ORG,
            groupUuids: ['group-uuid'],
        });
        expect(schedulerClient.scheduleTask).toHaveBeenCalledWith(
            EE_SCHEDULER_TASKS.SEND_CONTENT_REVIEW_NOTIFICATION,
            expect.objectContaining({ recipientUserUuids: [ADMIN] }),
        );
    });

    test('decisions go to the requester only', async () => {
        const { service, notificationsModel, schedulerClient } = buildService();

        await service.notifyDecided({
            item: { ...item, verifiedOnApprove: true },
            event: ContentReviewNotificationEvent.APPROVED,
            organizationUuid: ORG,
            actorUserUuid: ADMIN,
        });

        expect(
            notificationsModel.createContentReviewNotifications,
        ).toHaveBeenCalledWith(
            expect.objectContaining({
                recipients: [{ userUuid: REQUESTER }],
                message:
                    '"Weekly revenue" was approved, moved to Finance and verified',
            }),
        );
        expect(schedulerClient.scheduleTask).toHaveBeenCalledWith(
            EE_SCHEDULER_TASKS.SEND_CONTENT_REVIEW_NOTIFICATION,
            expect.objectContaining({
                recipientUserUuids: [REQUESTER],
                userUuid: ADMIN,
            }),
        );
    });

    test('messages cover every event', () => {
        expect(
            buildContentReviewNotificationMessage(
                item,
                ContentReviewNotificationEvent.REJECTED,
            ),
        ).toBe('"Weekly revenue" was not approved for Finance');
        expect(
            buildContentReviewNotificationMessage(
                { ...item, content: null, targetSpaceName: null },
                ContentReviewNotificationEvent.APPROVED,
            ),
        ).toBe('"Deleted content" was approved and moved to a shared space');
    });

    test('messages for in-place requests name the content space and never a move', () => {
        expect(
            buildContentReviewNotificationMessage(
                { ...inPlaceItem, verifiedOnApprove: true },
                ContentReviewNotificationEvent.APPROVED,
            ),
        ).toBe('"Weekly revenue" was approved and verified in Finance');
        expect(
            buildContentReviewNotificationMessage(
                inPlaceItem,
                ContentReviewNotificationEvent.REJECTED,
            ),
        ).toBe('"Weekly revenue" was not approved for verification in Finance');
        expect(
            buildContentReviewNotificationMessage(
                { ...inPlaceItem, sourceSpaceName: null },
                ContentReviewNotificationEvent.SUBMITTED,
            ),
        ).toBe(
            'Ada Lovelace asked for "Weekly revenue" in its space to be verified',
        );
    });

    test('verify-and-move requests notify target-space editors and name both spaces', async () => {
        const verifyAndMoveItem: ContentReviewRequestListItem = {
            ...inPlaceItem,
            requestType: ContentReviewRequestType.VERIFY_AND_MOVE,
            targetSpaceUuid: 'verified-space',
            targetSpaceName: 'Finance verified',
        };
        const { service, spacePermissionService } = buildService();

        await service.notifySubmitted({
            item: verifyAndMoveItem,
            settings,
            organizationUuid: ORG,
        });

        expect(
            spacePermissionService.getPaginatedSpaceAccess,
        ).toHaveBeenCalledWith('verified-space', {});
        expect(
            buildContentReviewNotificationMessage(
                verifyAndMoveItem,
                ContentReviewNotificationEvent.SUBMITTED,
            ),
        ).toBe(
            'Ada Lovelace asked for "Weekly revenue" in Finance to be verified and moved to Finance verified',
        );
        expect(
            buildContentReviewNotificationMessage(
                { ...verifyAndMoveItem, verifiedOnApprove: true },
                ContentReviewNotificationEvent.APPROVED,
            ),
        ).toBe(
            '"Weekly revenue" was approved, verified and moved to Finance verified',
        );
        expect(
            buildContentReviewNotificationMessage(
                verifyAndMoveItem,
                ContentReviewNotificationEvent.REJECTED,
            ),
        ).toBe(
            '"Weekly revenue" was not approved for verification and stays in Finance',
        );
    });
});
