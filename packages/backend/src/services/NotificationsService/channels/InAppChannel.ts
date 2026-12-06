import {
    assertUnreachable,
    type NotificationEvent,
    type NotificationReason,
    type SessionUser,
    type UUID,
} from '@lightdash/common';
import type { NotificationsModel } from '../../../models/NotificationsModel/NotificationsModel';
import type { NotificationContent } from './NotificationChannel';

export class InAppChannel {
    private readonly notificationsModel: Pick<
        NotificationsModel,
        'recordNotification'
    >;

    constructor({
        notificationsModel,
    }: {
        notificationsModel: InAppChannel['notificationsModel'];
    }) {
        this.notificationsModel = notificationsModel;
    }

    /** Returns the notification's id, which messages on other channels carry. */
    async send(
        recipient: SessionUser,
        event: NotificationEvent,
        reason: NotificationReason,
        content: NotificationContent,
    ): Promise<UUID> {
        return this.notificationsModel.recordNotification({
            organizationUuid: event.organizationUuid,
            userUuid: recipient.userUuid,
            category: event.category,
            type: event.type,
            eventKey: event.eventKey,
            reason,
            subject: event.subject,
            ...InAppChannel.render(content),
        });
    }

    private static render({ action, link, subject }: NotificationContent) {
        const { kind } = subject;
        switch (kind) {
            case 'dashboardTile':
                return {
                    title: subject.tileName
                        ? `${action} in ${subject.tileName}`
                        : action,
                    message: subject.dashboardName,
                    path: link.path,
                };
            default:
                return assertUnreachable(
                    kind,
                    'Unknown notification subject kind',
                );
        }
    }
}
