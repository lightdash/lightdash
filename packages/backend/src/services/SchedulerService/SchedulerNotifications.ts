import {
    NotFoundError,
    type OrganizationMemberProfile,
    type SchedulerPauseNotice,
    type SheetsFailureNotice,
    type SheetsFailureNoticePayload,
} from '@lightdash/common';
import { sortBy } from 'es-toolkit/compat';
import type EmailClient from '../../clients/EmailClient/EmailClient';
import type { SlackClient } from '../../clients/Slack/SlackClient';
import { truncateText } from '../../clients/Slack/SlackMessageBlocks';
import type { ServiceAccountModel } from '../../ee/models/ServiceAccountModel';
import Logger from '../../logging/logger';
import type { EmailModel } from '../../models/EmailModel';
import type { NotificationsModel } from '../../models/NotificationsModel/NotificationsModel';
import type { OrganizationMemberProfileModel } from '../../models/OrganizationMemberProfileModel';

type SheetsAttemptWarning = {
    type: 'warning';
    eventKey: string;
    reason: string;
};

export type SchedulerNoticeDelivery =
    | (SchedulerPauseNotice & { channel: 'inApp' })
    | (SheetsFailureNotice & { channel: SchedulerNoticeChannel })
    | { schedulerUuid: string; event: SheetsAttemptWarning; channel: 'inApp' };

export type SchedulerNotification = {
    schedulerUuid: string;
    event: SchedulerNoticeDelivery['event'];
    organizationUuid: string;
    ownerUuid: string;
    schedulerName: string;
    deliveryUrl: string;
};

export type SchedulerNoticeChannel =
    | SheetsFailureNoticePayload['channel']
    | 'inApp';

type Dependencies = {
    notificationsModel: Pick<NotificationsModel, 'createInAppNotification'>;
    serviceAccountModel:
        | Pick<ServiceAccountModel, 'getCreatorForAccountUser'>
        | undefined;
    emailClient: Pick<
        EmailClient,
        'canSendEmail' | 'sendGenericNotificationEmail'
    >;
    slackClient: Pick<
        SlackClient,
        'isEnabled' | 'getNotificationChannel' | 'postMessage'
    >;
    organizationMemberProfileModel: Pick<
        OrganizationMemberProfileModel,
        'getOrganizationMemberByUuid' | 'getOrganizationAdmins'
    >;
    emailModel: Pick<EmailModel, 'getPrimaryEmailStatus'>;
};

const findOrNull = <T>(query: Promise<T>): Promise<T | null> =>
    query.catch((error: unknown) => {
        if (error instanceof NotFoundError) return null;
        throw error;
    });

async function notificationRecipient(
    {
        organizationMemberProfileModel,
        emailModel,
        serviceAccountModel,
    }: Dependencies,
    { organizationUuid, ownerUuid, event }: SchedulerNotification,
): Promise<{ userUuid: string; email: string } | null> {
    const verifiedAddress = async (member: OrganizationMemberProfile) => {
        if (!member.isActive || member.isPending) return null;
        const email = await findOrNull(
            emailModel.getPrimaryEmailStatus(member.userUuid),
        );
        return email?.isVerified
            ? { userUuid: member.userUuid, email: email.email }
            : null;
    };
    const requestedUuid =
        event.type === 'deliveryPaused'
            ? (event.recipientUserUuid ?? null)
            : null;
    if (requestedUuid) {
        const requested = await findOrNull(
            organizationMemberProfileModel.getOrganizationMemberByUuid(
                organizationUuid,
                requestedUuid,
            ),
        );
        const requestedAddress =
            requested && (await verifiedAddress(requested));
        if (requestedAddress) return requestedAddress;
    }
    // Membership lookups exclude service accounts and use the delivery's organization.
    const owner = await findOrNull(
        organizationMemberProfileModel.getOrganizationMemberByUuid(
            organizationUuid,
            ownerUuid,
        ),
    );
    const ownerAddress = owner && (await verifiedAddress(owner));
    if (ownerAddress) return ownerAddress;

    if (!owner && serviceAccountModel) {
        const creatorUuid = await serviceAccountModel.getCreatorForAccountUser(
            organizationUuid,
            ownerUuid,
        );
        if (creatorUuid) {
            const creator = await findOrNull(
                organizationMemberProfileModel.getOrganizationMemberByUuid(
                    organizationUuid,
                    creatorUuid,
                ),
            );
            const creatorAddress = creator && (await verifiedAddress(creator));
            if (creatorAddress) return creatorAddress;
        }
    }

    const admins =
        await organizationMemberProfileModel.getOrganizationAdmins(
            organizationUuid,
        );
    const addresses = await Promise.all(
        admins
            .filter((member) => member.userUuid !== ownerUuid)
            .map(verifiedAddress),
    );
    // Send one copy, choosing the same admin across worker retries.
    return (
        sortBy(
            addresses.filter((address) => address !== null),
            [(address) => address.email],
        )[0] ?? null
    );
}

export async function notifySchedulerFailure(
    deps: Dependencies,
    notice: SchedulerNotification,
    channel: SchedulerNoticeChannel,
): Promise<void> {
    const { event, schedulerName, deliveryUrl } = notice;
    const subject = `Scheduled delivery paused: ${schedulerName}`;
    const message = `${event.reason} Review the delivery settings before resuming it.`;
    if (channel === 'slack') {
        if (!deps.slackClient.isEnabled) return;
        const slackChannel = await deps.slackClient.getNotificationChannel(
            notice.organizationUuid,
        );
        if (!slackChannel) return;
        await deps.slackClient.postMessage({
            organizationUuid: notice.organizationUuid,
            channel: slackChannel,
            text: subject,
            mrkdwn: false,
            link_names: false,
            unfurl_links: false,
            unfurl_media: false,
            blocks: [
                {
                    type: 'section',
                    text: {
                        type: 'plain_text',
                        text: truncateText(`${subject}\n${message}`, 3000),
                    },
                    accessory: {
                        type: 'button',
                        text: { type: 'plain_text', text: 'Open delivery' },
                        action_id: 'open_delivery',
                        url: deliveryUrl,
                    },
                },
            ],
        });
        return;
    }

    if (channel === 'email' && !deps.emailClient.canSendEmail()) {
        Logger.info(
            `Skipping Sheets failure email for scheduler ${notice.schedulerUuid}: email is not configured`,
        );
        return;
    }
    const recipient = await notificationRecipient(deps, notice);
    if (!recipient) {
        throw new Error(
            `No active owner, service account creator, or organization admin with a verified email for scheduler ${notice.schedulerUuid}`,
        );
    }
    if (channel === 'inApp') {
        await deps.notificationsModel.createInAppNotification({
            userUuid: recipient.userUuid,
            organizationUuid: notice.organizationUuid,
            ...(event.type === 'warning'
                ? {
                      eventKey: event.eventKey,
                      title: `Sync warning: ${schedulerName}`,
                      severity: 'warning',
                  }
                : {
                      ...(event.type === 'deliveryPaused'
                          ? { notificationId: event.notificationId }
                          : {
                                eventKey: `sheets-paused:${notice.schedulerUuid}:${event.scheduledTime}`,
                            }),
                      title: `Automatically paused: ${schedulerName}`,
                  }),
            message:
                event.type === 'deliveryPaused'
                    ? (event.inAppMessage ??
                      `${event.reason} Add a destination and resume the delivery.`)
                    : event.reason,
            path: deliveryUrl,
        });
        return;
    }
    await deps.emailClient.sendGenericNotificationEmail(
        [recipient.email],
        subject,
        subject,
        `${message}\n\n[Open delivery](${deliveryUrl})`,
    );
}
