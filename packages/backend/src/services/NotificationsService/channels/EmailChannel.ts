import type { SessionUser } from '@lightdash/common';
import { escape } from 'es-toolkit/compat';
import type EmailClient from '../../../clients/EmailClient/EmailClient';
import type {
    NotificationChannel,
    NotificationContent,
    SendOutcome,
} from './NotificationChannel';

// The email body is rendered as markdown. Text inside an HTML block is left
// alone until the next blank line, so line breaks must not survive.
const toHtml = (text: string) => escape(text).replace(/\r\n|\r|\n/g, '<br>');

const getLocation = ({
    dashboardName,
    tileName,
}: NotificationContent['subject']) =>
    [dashboardName, tileName].filter(Boolean).join(' › ');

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
        items: NotificationContent[],
    ): Promise<SendOutcome> {
        if (
            !recipient.isActive ||
            !recipient.email ||
            !recipient.isEmailVerified
        ) {
            return {
                status: 'skipped',
                reason: 'Recipient has no active account with a verified email',
            };
        }
        const [{ title }] = items;
        await this.emailClient.sendGenericNotificationEmail(
            [recipient.email],
            title,
            title,
            items.map((item) => this.renderHtml(item)).join('\n\n'),
            [],
            [title, ...items.map((item) => this.renderText(item))].join('\n\n'),
        );
        return { status: 'sent' };
    }

    private renderHtml({ subject, body, link }: NotificationContent): string {
        return [
            `<p><strong>${toHtml(getLocation(subject))}</strong></p>`,
            `<blockquote>${toHtml(body)}</blockquote>`,
            `[${link.label}](${this.siteUrl}${link.path})`,
        ].join('\n\n');
    }

    private renderText({ subject, body, link }: NotificationContent): string {
        return [
            getLocation(subject),
            body,
            `${link.label}: ${this.siteUrl}${link.path}`,
        ].join('\n\n');
    }
}
