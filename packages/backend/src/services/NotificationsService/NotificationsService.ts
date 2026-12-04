import { subject } from '@casl/ability';
import {
    ApiNotificationResourceType,
    ApiNotificationUpdateParams,
    assertUnreachable,
    ForbiddenError,
    getErrorMessage,
    InvalidUser,
    Notification,
    NotificationChannelId,
    notificationEventSchema,
    ParameterError,
    SCHEDULER_TASKS,
    type HandleNotificationEventPayload,
    type NotificationCategory,
    type NotificationEvent,
    type NotificationPreference,
    type NotificationReason,
    type NotificationSubject,
    type NotificationSubjectKind,
    type NotificationSubjectRef,
    type OrganizationNotificationPreference,
    type RegisteredAccount,
    type SessionUser,
    type UserNotificationPreference,
    type UUID,
} from '@lightdash/common';
import * as Sentry from '@sentry/node';
import type { NotificationMessageOutcome } from '../../database/entities/notifications';
import type { NotificationPreferencesModel } from '../../models/NotificationPreferencesModel';
import {
    NotificationsModel,
    type NotificationMessageKey,
} from '../../models/NotificationsModel/NotificationsModel';
import type { UserModel } from '../../models/UserModel';
import type { SchedulerClient } from '../../scheduler/SchedulerClient';
import { BaseService } from '../BaseService';
import type {
    NotificationChannels,
    NotificationContent,
} from './channels/NotificationChannel';
import type { NotificationLoaders } from './NotificationLoaders';

const HANDLE_EVENT_MAX_ATTEMPTS = 3;

/** Where each reason goes besides in-app, which always gets the notification. */
const MESSAGE_CHANNELS: Record<NotificationReason, NotificationChannelId[]> = {
    mention: [NotificationChannelId.EMAIL],
    participant: [],
};

type LoadedNotification = {
    canView(recipient: SessionUser): Promise<boolean>;
    getContent(reason: NotificationReason): NotificationContent;
};

/** An older version may have queued the event, so its shape is not known yet. */
type QueuedEvent = Omit<HandleNotificationEventPayload, 'event'> & {
    event: unknown;
};

type NotificationsServiceArguments = {
    notificationsModel: NotificationsModel;
    notificationPreferencesModel: NotificationPreferencesModel;
    userModel: Pick<UserModel, 'findSessionUserAndOrgByUuid'>;
    schedulerClient: Pick<SchedulerClient, 'scheduleTask'>;
    loaders: NotificationLoaders;
    channels: NotificationChannels;
};

export class NotificationsService extends BaseService {
    private readonly notificationsModel: NotificationsModel;

    private readonly notificationPreferencesModel: NotificationPreferencesModel;

    private readonly userModel: NotificationsServiceArguments['userModel'];

    private readonly schedulerClient: NotificationsServiceArguments['schedulerClient'];

    private readonly loaders: NotificationLoaders;

    private readonly channels: NotificationChannels;

    constructor(args: NotificationsServiceArguments) {
        super();
        this.notificationsModel = args.notificationsModel;
        this.notificationPreferencesModel = args.notificationPreferencesModel;
        this.userModel = args.userModel;
        this.schedulerClient = args.schedulerClient;
        this.loaders = args.loaders;
        this.channels = args.channels;
    }

    /** Queues the event. Never throws, so it cannot fail the caller's request. */
    async raise(event: NotificationEvent): Promise<void> {
        if (Object.keys(event.recipients).length === 0) return;
        try {
            await this.schedulerClient.scheduleTask(
                SCHEDULER_TASKS.NOTIFY_RECIPIENTS,
                {
                    organizationUuid: event.organizationUuid,
                    projectUuid: event.projectUuid,
                    userUuid: event.actorUserUuid,
                    event,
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
    async handleEvent(job: QueuedEvent): Promise<void> {
        const { data: event, error } = notificationEventSchema.safeParse(
            job.event,
        );
        if (!event) {
            this.logger.warn('Dropped an unknown notification event', {
                organizationUuid: job.organizationUuid,
                userUuid: job.userUuid,
                error: getErrorMessage(error),
            });
            return;
        }

        const notification = await this.load(event);
        if (!notification) return;
        await Promise.all(
            Object.entries(event.recipients)
                .filter(([userUuid]) => userUuid !== event.actorUserUuid)
                .map(([userUuid, reason]) =>
                    this.notify(event, notification, userUuid, reason),
                ),
        );
    }

    private async notify(
        {
            organizationUuid,
            category,
            type,
            eventKey,
            subject: eventSubject,
        }: NotificationEvent,
        notification: LoadedNotification,
        userUuid: UUID,
        reason: NotificationReason,
    ): Promise<void> {
        const recipient = await this.findRecipient(userUuid, organizationUuid);
        if (!recipient || !(await notification.canView(recipient))) return;

        const content = notification.getContent(reason);
        const notificationUuid =
            await this.notificationsModel.recordNotification({
                organizationUuid,
                userUuid,
                category,
                type,
                eventKey,
                reason,
                subject: eventSubject,
                ...NotificationsService.getInAppContent(content),
            });
        await Promise.all(
            MESSAGE_CHANNELS[reason].map(async (channel) => {
                const recipientAndChannel = {
                    organizationUuid,
                    userUuid,
                    channel,
                };
                const isOn =
                    await this.notificationPreferencesModel.isChannelOn({
                        ...recipientAndChannel,
                        category,
                        reason,
                    });
                if (!isOn) return;
                const message = { ...recipientAndChannel, notificationUuid };
                if (!(await this.notificationsModel.claimMessage(message))) {
                    return;
                }
                await this.notificationsModel.recordMessageOutcome(
                    message,
                    await this.send(message, recipient, content),
                );
            }),
        );
    }

    private static getInAppContent({
        action,
        link,
        subject: content,
    }: NotificationContent) {
        const { kind } = content;
        switch (kind) {
            case 'dashboardTile':
                return {
                    title: content.tileName
                        ? `${action} in ${content.tileName}`
                        : action,
                    message: content.dashboardName,
                    path: link.path,
                };
            default:
                return assertUnreachable(
                    kind,
                    'Unknown notification subject kind',
                );
        }
    }

    private async findRecipient(
        userUuid: UUID,
        organizationUuid: UUID,
    ): Promise<SessionUser | null> {
        try {
            return await this.userModel.findSessionUserAndOrgByUuid(
                userUuid,
                organizationUuid,
            );
        } catch (error) {
            if (error instanceof InvalidUser) return null;
            throw error;
        }
    }

    // Both generic, so TypeScript pairs each loader with its own input
    private async loadSubject<K extends NotificationSubjectKind>(
        kind: K,
        ref: NotificationSubjectRef<K>,
    ) {
        return this.loaders.subjects[kind](ref);
    }

    private async loadCategory<C extends NotificationCategory>(
        category: C,
        event: NotificationEvent<C>,
        loadedSubject: NotificationSubject<
            NotificationEvent<C>['subject']['kind']
        >,
    ) {
        return this.loaders.categories[category](event, loadedSubject);
    }

    /** Returns null when the subject, or what happened to it, no longer exists. */
    private async load(
        event: NotificationEvent,
    ): Promise<LoadedNotification | null> {
        const loaded = await this.loadSubject(
            event.subject.kind,
            event.subject,
        );
        if (!loaded) return null;
        const category = await this.loadCategory(
            event.category,
            event,
            loaded.subject,
        );
        if (!category) return null;
        return {
            canView: async (recipient) =>
                category.canView(recipient) &&
                (await loaded.canView(recipient)),
            getContent: (reason) => ({
                ...category.getWords(reason),
                subject: loaded.subject,
            }),
        };
    }

    private async send(
        message: NotificationMessageKey & { organizationUuid: UUID },
        recipient: SessionUser,
        content: NotificationContent,
    ): Promise<NotificationMessageOutcome> {
        const channel = this.channels[message.channel];
        try {
            if (!(await channel.isAvailable(message.organizationUuid))) {
                return { status: 'skipped', reason: 'channel_unavailable' };
            }
            return await channel.send(recipient, content);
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

    private static getUserInOrganization(account: RegisteredAccount) {
        const { organizationUuid } = account.organization;
        if (!organizationUuid) throw new ForbiddenError();
        return { organizationUuid, userUuid: account.user.userUuid };
    }

    async getUserPreferences(
        account: RegisteredAccount,
    ): Promise<UserNotificationPreference[]> {
        const user = NotificationsService.getUserInOrganization(account);
        const preferences =
            await this.notificationPreferencesModel.getUserPreferences(user);
        return Promise.all(
            preferences.map(async (preference) => {
                const isAvailable = await this.channels[
                    preference.channel
                ].isAvailable(user.organizationUuid);
                return isAvailable
                    ? preference
                    : { ...preference, status: 'channel_unavailable' };
            }),
        );
    }

    async updateUserPreference(
        account: RegisteredAccount,
        preference: NotificationPreference,
    ): Promise<UserNotificationPreference[]> {
        const user = NotificationsService.getUserInOrganization(account);
        const current =
            await this.notificationPreferencesModel.getUserPreferences(user);
        if (
            current.some(
                ({ category, channel, status }) =>
                    category === preference.category &&
                    channel === preference.channel &&
                    status === 'off_for_organization',
            )
        ) {
            throw new ParameterError('This is off for everyone');
        }
        await this.notificationPreferencesModel.updateUserPreference(
            user,
            preference,
        );
        return this.getUserPreferences(account);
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
