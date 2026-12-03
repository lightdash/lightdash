import { subject } from '@casl/ability';
import {
    ApiNotificationResourceType,
    ApiNotificationUpdateParams,
    assertUnreachable,
    ForbiddenError,
    getErrorMessage,
    Notification,
    NotificationChannelId,
    SCHEDULER_TASKS,
    type NotificationEvent,
    type NotificationPreference,
    type OrganizationNotificationPreference,
    type RegisteredAccount,
    type SessionUser,
    type UUID,
} from '@lightdash/common';
import * as Sentry from '@sentry/node';
import type { NotificationPreferencesModel } from '../../models/NotificationPreferencesModel';
import {
    NotificationsModel,
    type NotificationMessageKey,
    type NotificationMessageOutcome,
} from '../../models/NotificationsModel/NotificationsModel';
import type { SchedulerClient } from '../../scheduler/SchedulerClient';
import { BaseService } from '../BaseService';
import type {
    NotificationChannels,
    NotificationContent,
} from './channels/NotificationChannel';
import type { NotificationLoaders } from './NotificationLoader';

const HANDLE_EVENT_MAX_ATTEMPTS = 3;

type NotificationsServiceArguments = {
    notificationsModel: NotificationsModel;
    notificationPreferencesModel: NotificationPreferencesModel;
    schedulerClient: Pick<SchedulerClient, 'scheduleTask'>;
    loaders: NotificationLoaders;
    channels: NotificationChannels;
};

export class NotificationsService extends BaseService {
    private readonly notificationsModel: NotificationsModel;

    private readonly notificationPreferencesModel: NotificationPreferencesModel;

    private readonly schedulerClient: NotificationsServiceArguments['schedulerClient'];

    private readonly loaders: NotificationLoaders;

    private readonly channels: NotificationChannels;

    constructor(args: NotificationsServiceArguments) {
        super();
        this.notificationsModel = args.notificationsModel;
        this.notificationPreferencesModel = args.notificationPreferencesModel;
        this.schedulerClient = args.schedulerClient;
        this.loaders = args.loaders;
        this.channels = args.channels;
    }

    /** Queues the event. Never throws, so it cannot fail the caller's request. */
    async raise(event: NotificationEvent): Promise<void> {
        const recipients = event.recipients.filter(
            ({ userUuid }) => userUuid !== event.actorUserUuid,
        );
        if (recipients.length === 0) return;
        try {
            await this.schedulerClient.scheduleTask(
                SCHEDULER_TASKS.HANDLE_NOTIFICATION_EVENT,
                {
                    organizationUuid: event.organizationUuid,
                    projectUuid: event.projectUuid,
                    userUuid: event.actorUserUuid,
                    event: { ...event, recipients },
                },
                undefined,
                HANDLE_EVENT_MAX_ATTEMPTS,
            );
        } catch (error) {
            this.logger.error('Failed to queue notification event', {
                eventKey: event.eventKey,
                organizationUuid: event.organizationUuid,
                userUuid: event.actorUserUuid,
                error: getErrorMessage(error),
            });
            Sentry.captureException(error);
        }
    }

    /** Safe to run more than once for the same event. */
    async handleEvent(event: NotificationEvent): Promise<void> {
        const messages = event.recipients.flatMap((recipient) =>
            Object.values(NotificationChannelId).map((channel) => ({
                recipient,
                channel,
            })),
        );
        const isOn = await Promise.all(
            messages.map(({ recipient, channel }) =>
                this.notificationPreferencesModel.isChannelOn({
                    organizationUuid: event.organizationUuid,
                    userUuid: recipient.userUuid,
                    category: event.category,
                    reason: recipient.reason,
                    channel,
                }),
            ),
        );
        const wanted = messages.filter((_, index) => isOn[index]);
        if (wanted.length === 0) return;

        const notification = await this.loaders[event.category](event);
        await Promise.all(
            wanted.map(async ({ recipient, channel }) => {
                const message = {
                    organizationUuid: event.organizationUuid,
                    userUuid: recipient.userUuid,
                    eventKey: event.eventKey,
                    channel,
                };
                // Must come before the claim: if it throws, the job retries
                const viewer = notification
                    ? await notification.findViewer(recipient.userUuid)
                    : null;
                if (!(await this.notificationsModel.claimMessage(message))) {
                    return;
                }
                await this.notificationsModel.recordMessageOutcome(
                    message,
                    notification && viewer
                        ? await this.send(
                              message,
                              viewer,
                              notification.getContent(recipient.reason),
                          )
                        : {
                              status: 'skipped',
                              reason: notification
                                  ? 'The recipient cannot see the content'
                                  : 'The content was deleted',
                          },
                );
            }),
        );
    }

    private async send(
        message: NotificationMessageKey,
        recipient: SessionUser,
        content: NotificationContent,
    ): Promise<NotificationMessageOutcome> {
        const channel = this.channels[message.channel];
        try {
            if (!(await channel.isAvailable(message.organizationUuid))) {
                return {
                    status: 'skipped',
                    reason: 'The channel is not available',
                };
            }
            return await channel.send(recipient, [content]);
        } catch (error) {
            this.logger.error('Failed to send notification message', {
                ...message,
                error: getErrorMessage(error),
            });
            return { status: 'failed', reason: getErrorMessage(error) };
        }
    }

    private assertCanManageOrganization(account: RegisteredAccount): string {
        const organizationUuid = account.organization?.organizationUuid;
        if (
            !organizationUuid ||
            this.createAuditedAbility(account).cannot(
                'manage',
                subject('Organization', { organizationUuid }),
            )
        ) {
            throw new ForbiddenError();
        }
        return organizationUuid;
    }

    private async getPreferencesWithAvailability(
        organizationUuid: UUID,
    ): Promise<OrganizationNotificationPreference[]> {
        const preferences =
            await this.notificationPreferencesModel.getOrganizationPreferences(
                organizationUuid,
            );
        return Promise.all(
            preferences.map(async (preference) => ({
                ...preference,
                available:
                    await this.channels[preference.channel].isAvailable(
                        organizationUuid,
                    ),
            })),
        );
    }

    async getOrganizationPreferences(
        account: RegisteredAccount,
    ): Promise<OrganizationNotificationPreference[]> {
        return this.getPreferencesWithAvailability(
            this.assertCanManageOrganization(account),
        );
    }

    async updateOrganizationPreference(
        account: RegisteredAccount,
        preference: NotificationPreference,
    ): Promise<OrganizationNotificationPreference[]> {
        const organizationUuid = this.assertCanManageOrganization(account);
        await this.notificationPreferencesModel.upsertOrganizationPreference(
            organizationUuid,
            preference,
        );
        return this.getPreferencesWithAvailability(organizationUuid);
    }

    async getNotifications(
        {
            userUuid,
            organizationUuid,
        }: Pick<SessionUser, 'userUuid' | 'organizationUuid'>,
        type: ApiNotificationResourceType,
    ): Promise<Notification[]> {
        switch (type) {
            case ApiNotificationResourceType.InApp:
                return organizationUuid
                    ? this.notificationsModel.getInAppNotifications({
                          userUuid,
                          organizationUuid,
                      })
                    : [];
            case ApiNotificationResourceType.DashboardComments:
                return this.notificationsModel.getDashboardCommentNotifications(
                    userUuid,
                );
            case ApiNotificationResourceType.AiReview:
                return this.notificationsModel.getAiReviewNotifications(
                    userUuid,
                );
            case ApiNotificationResourceType.ContentReview:
                return this.notificationsModel.getContentReviewNotifications(
                    userUuid,
                );
            case ApiNotificationResourceType.AiCreditAllowance:
                return this.notificationsModel.getAiCreditAllowanceNotifications(
                    userUuid,
                );
            default:
                return assertUnreachable(
                    type,
                    `Unknown notification resource type ${type}`,
                );
        }
    }

    async updateNotification(
        userUuid: string,
        notificationId: string,
        updateData: ApiNotificationUpdateParams,
    ): Promise<number> {
        return this.notificationsModel.updateNotification(
            userUuid,
            notificationId,
            updateData,
        );
    }
}
