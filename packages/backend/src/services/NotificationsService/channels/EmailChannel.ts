import {
    assertUnreachable,
    NOTIFICATION_SETTINGS_PATH,
    type NotificationSubject,
    type SessionUser,
} from '@lightdash/common';
import { escape } from 'es-toolkit/compat';
import type EmailClient from '../../../clients/EmailClient/EmailClient';
import type {
    NotificationChannel,
    NotificationContent,
} from './NotificationChannel';

// The email body is rendered as markdown. Text inside an HTML block is left
// alone until the next blank line, so line breaks must not survive.
const toHtml = (text: string) => escape(text).replace(/\r\n|\r|\n/g, '<br>');

const getLocation = (subject: NotificationSubject): string => {
    const { kind } = subject;
    switch (kind) {
        case 'dashboardTile':
            return [subject.dashboardName, subject.tileName]
                .filter(Boolean)
                .join(' › ');
        default:
            return assertUnreachable(kind, 'Unknown notification subject kind');
    }
};

export class EmailChannel implements NotificationChannel {
    private readonly emailClient: Pick<
        EmailClient,
        'canSendEmail' | 'sendGenericNotificationEmail'
    >;

    private readonly siteUrl: string;

    constructor({
        emailClient,
        siteUrl,
    }: {
        emailClient: EmailChannel['emailClient'];
        siteUrl: string;
    }) {
        this.emailClient = emailClient;
        this.siteUrl = siteUrl;
    }

    async isAvailable(): Promise<boolean> {
        return this.emailClient.canSendEmail();
    }

    async send(
        recipient: SessionUser,
        content: NotificationContent,
    ): ReturnType<NotificationChannel['send']> {
        if (!recipient.isActive) {
            return { status: 'skipped', reason: 'recipient_inactive' };
        }
        if (!recipient.email || !recipient.isEmailVerified) {
            return {
                status: 'skipped',
                reason: 'recipient_email_not_verified',
            };
        }
        const { title } = content;
        await this.emailClient.sendGenericNotificationEmail(
            [recipient.email],
            title,
            title,
            this.renderHtml(content),
            [],
            this.renderText(content),
        );
        return { status: 'sent' };
    }

    private getUrl(path: string): string {
        return new URL(path, this.siteUrl).href;
    }

    private renderHtml({ subject, body, link }: NotificationContent): string {
        return [
            `<p><strong>${toHtml(getLocation(subject))}</strong></p>`,
            `<blockquote>${toHtml(body)}</blockquote>`,
            `[${link.label}](${this.getUrl(link.path)})`,
            `<br><small>[Manage notifications](${this.getUrl(NOTIFICATION_SETTINGS_PATH)})</small>`,
        ].join('\n\n');
    }

    private renderText({
        title,
        subject,
        body,
        link,
    }: NotificationContent): string {
        return [
            title,
            getLocation(subject),
            body,
            `${link.label}: ${this.getUrl(link.path)}`,
            `Manage notifications: ${this.getUrl(NOTIFICATION_SETTINGS_PATH)}`,
        ].join('\n\n');
    }
}
