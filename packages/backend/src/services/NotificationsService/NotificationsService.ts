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
    type NotificationDigestKey,
    type NotificationEvent,
    type NotificationPreference,
    type NotificationReason,
    type NotificationSubject,
    type NotificationSubjectKind,
    type NotificationSubjectRef,
    type OrganizationNotificationPreference,
    type RegisteredAccount,
    type SessionUser,
    type SwitchableChannelId,
    type UserNotificationPreference,
    type UUID,
} from '@lightdash/common';
import * as Sentry from '@sentry/node';
import type {
    NotificationMessageOutcome,
    NotificationSkipReason,
} from '../../database/entities/notifications';
import type { NotificationPreferencesModel } from '../../models/NotificationPreferencesModel';
import type { NotificationsModel } from '../../models/NotificationsModel/NotificationsModel';
import type { UserModel } from '../../models/UserModel';
import type { SchedulerClient } from '../../scheduler/SchedulerClient';
import { BaseService } from '../BaseService';
import type {
    NotificationChannels,
    NotificationContent,
    NotificationContents,
} from './channels/NotificationChannel';
import type { NotificationLoaders } from './NotificationLoaders';

const HANDLE_EVENT_MAX_ATTEMPTS = 3;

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
    schedulerClient: Pick<
        SchedulerClient,
        'scheduleTask' | 'scheduleNotificationDigest'
    >;
    loaders: NotificationLoaders;
    channels: NotificationChannels;
};

export class NotificationsService extends BaseService {
    /** Where each reason goes besides in-app, which always gets the notification. */
    private static readonly MESSAGE_CHANNELS: Record<
        NotificationReason,
        SwitchableChannelId[]
    > = {
        mention: [NotificationChannelId.EMAIL],
        participant: [],
    };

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
        event: NotificationEvent,
        notification: LoadedNotification,
        userUuid: UUID,
        reason: NotificationReason,
    ): Promise<void> {
        const { organizationUuid, category } = event;
        const recipient = await this.findRecipient(userUuid, organizationUuid);
        if (!recipient || !(await notification.canView(recipient))) return;

        const content = notification.getContent(reason);
        const notificationUuid = await this.channels[
            NotificationChannelId.IN_APP
        ].send(recipient, event, reason, content);
        await Promise.all(
            NotificationsService.MESSAGE_CHANNELS[reason].map(
                async (channel) => {
                    const digest = { organizationUuid, userUuid, channel };
                    const isOn =
                        await this.notificationPreferencesModel.isChannelOn({
                            ...digest,
                            category,
                            reason,
                        });
                    if (!isOn) return;
                    await this.notificationsModel.addWaitingMessage({
                        ...digest,
                        notificationUuid,
                        event: { ...event, recipients: { [userUuid]: reason } },
                    });
                    await this.scheduleDigest(digest, new Date(), 'join');
                },
            ),
        );
    }

    /** Safe to run more than once: each message is claimed by one run only. */
    async sendDigest({
        organizationUuid,
        userUuid,
        channel,
    }: NotificationDigestKey): Promise<void> {
        const digest = { organizationUuid, userUuid, channel };
        const allWaiting =
            await this.notificationsModel.getWaitingMessages(digest);
        if (allWaiting.length === 0) return;
        // A late run sends only the first window; later messages open the next one
        const closesAt = this.getDigestCloseTime(
            digest,
            allWaiting[0].createdAt,
        );
        // Early after a retry or clock drift: send when the window closes instead
        if (closesAt > new Date()) {
            await this.scheduleDigest(digest, allWaiting[0].createdAt, 'set');
            return;
        }
        const waiting = allWaiting.filter(
            ({ createdAt }) => createdAt <= closesAt,
        );
        const nextWindow = allWaiting.find(
            ({ createdAt }) => createdAt > closesAt,
        );
        const recipient = await this.findRecipient(
            digest.userUuid,
            digest.organizationUuid,
        );
        const prepared = await Promise.all(
            waiting.map(async ({ notificationUuid, event }) => ({
                notificationUuid,
                ...(recipient
                    ? await this.prepareMessage(digest, event)
                    : ({
                          status: 'skipped',
                          reason: 'recipient_not_found',
                      } as const)),
            })),
        );
        const claimed = new Set(
            await this.notificationsModel.claimMessages(
                digest,
                prepared.map(({ notificationUuid }) => notificationUuid),
            ),
        );
        const claimedMessages = prepared.filter(({ notificationUuid }) =>
            claimed.has(notificationUuid),
        );
        const ready = claimedMessages.flatMap((message) =>
            message.status === 'ready' ? [message] : [],
        );
        const [first, ...rest] = ready;
        if (first && recipient) {
            await this.notificationsModel.recordMessageOutcome(
                {
                    channel,
                    notificationUuids: ready.map(
                        ({ notificationUuid }) => notificationUuid,
                    ),
                },
                await this.send(digest, recipient, [
                    first.content,
                    ...rest.map(({ content }) => content),
                ]),
            );
        }
        await Promise.all(
            claimedMessages.map(async (message) =>
                message.status === 'skipped'
                    ? this.notificationsModel.recordMessageOutcome(
                          {
                              channel,
                              notificationUuids: [message.notificationUuid],
                          },
                          message,
                      )
                    : undefined,
            ),
        );
        // Only after this window is recorded, so a failing run cannot queue itself again
        if (nextWindow) {
            await this.scheduleDigest(digest, nextWindow.createdAt, 'set');
        }
    }

    private getDigestCloseTime(
        { channel }: NotificationDigestKey,
        opensAt: Date,
    ): Date {
        const { digestWindowMinutes } = this.channels[channel];
        return new Date(opensAt.getTime() + digestWindowMinutes * 60_000);
    }

    private async scheduleDigest(
        digest: NotificationDigestKey,
        opensAt: Date,
        mode: 'join' | 'set',
    ): Promise<void> {
        await this.schedulerClient.scheduleNotificationDigest(
            digest,
            this.getDigestCloseTime(digest, opensAt),
            mode,
        );
    }

    /** Everything that can fail and be retried, before the message is claimed. */
    private async prepareMessage(
        digest: NotificationDigestKey,
        storedEvent: unknown,
    ): Promise<
        | { status: 'ready'; content: NotificationContent }
        | { status: 'skipped'; reason: NotificationSkipReason }
    > {
        const { data: event } = notificationEventSchema.safeParse(storedEvent);
        const reason = event?.recipients[digest.userUuid];
        if (!event || !reason) {
            return { status: 'skipped', reason: 'unknown_event' };
        }
        const isOn = await this.notificationPreferencesModel.isChannelOn({
            ...digest,
            category: event.category,
            reason,
        });
        if (!isOn) return { status: 'skipped', reason: 'turned_off' };
        const notification = await this.load(event);
        if (!notification)
            return { status: 'skipped', reason: 'content_deleted' };
        return { status: 'ready', content: notification.getContent(reason) };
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
        digest: NotificationDigestKey,
        recipient: SessionUser,
        contents: NotificationContents,
    ): Promise<NotificationMessageOutcome> {
        const channel = this.channels[digest.channel];
        try {
            if (!(await channel.isAvailable(digest.organizationUuid))) {
                return { status: 'skipped', reason: 'channel_unavailable' };
            }
            return await channel.send(recipient, contents);
        } catch (error) {
            this.logger.error('Failed to send notification messages', {
                organizationUuid: digest.organizationUuid,
                userUuid: digest.userUuid,
                channel: digest.channel,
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
