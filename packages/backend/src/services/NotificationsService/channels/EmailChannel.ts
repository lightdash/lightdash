import {
    assertUnreachable,
    NOTIFICATION_SETTINGS_PATH,
    type NotificationSubject,
    type SessionUser,
} from '@lightdash/common';
import { escape } from 'es-toolkit/compat';
import type EmailClient from '../../../clients/EmailClient/EmailClient';
import type {
    NotificationContent,
    NotificationContents,
    SwitchableChannel,
} from './NotificationChannel';

// The email body is rendered as markdown. Text inside an HTML block is left
// alone until the next blank line, so line breaks must not survive.
const toHtml = (text: string) => escape(text).replace(/\r\n|\r|\n/g, '<br>');

/** The place to group by, such as a dashboard, and the part of it, such as a tile. */
const getPlace = (
    subject: NotificationSubject,
): { placeId: string; placeName: string; partName: string | null } => {
    const { kind } = subject;
    switch (kind) {
        case 'dashboardTile':
            return {
                placeId: subject.dashboardUuid,
                placeName: subject.dashboardName,
                partName: subject.tileName,
            };
        default:
            return assertUnreachable(kind, 'Unknown notification subject kind');
    }
};

const getLocation = (subject: NotificationSubject): string => {
    const { placeName, partName } = getPlace(subject);
    return partName ? `${placeName} › ${partName}` : placeName;
};

const getActionInPart = ({ action, subject }: NotificationContent): string => {
    const { partName } = getPlace(subject);
    return partName ? `${action} in ${partName}` : action;
};

/** Places in the order they first appear, each with its contents in order. */
const groupByPlace = (contents: NotificationContents) => {
    const groups = new Map<
        string,
        { name: string; contents: NotificationContent[] }
    >();
    contents.forEach((content) => {
        const { placeId, placeName } = getPlace(content.subject);
        const group = groups.get(placeId) ?? { name: placeName, contents: [] };
        groups.set(placeId, {
            ...group,
            contents: [...group.contents, content],
        });
    });
    return [...groups.values()];
};

export class EmailChannel implements SwitchableChannel {
    readonly digestWindowMinutes = 5;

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
        contents: NotificationContents,
    ): ReturnType<SwitchableChannel['send']> {
        if (!recipient.isActive) {
            return { status: 'skipped', reason: 'recipient_inactive' };
        }
        if (!recipient.email || !recipient.isEmailVerified) {
            return {
                status: 'skipped',
                reason: 'recipient_email_not_verified',
            };
        }
        const [first, ...rest] = contents;
        const title =
            rest.length === 0
                ? first.title
                : `${first.title}, and ${rest.length} more`;
        const body =
            rest.length === 0
                ? this.renderOne(first)
                : this.renderMany(contents);
        const settings = this.getUrl(NOTIFICATION_SETTINGS_PATH);
        await this.emailClient.sendGenericNotificationEmail(
            [recipient.email],
            title,
            title,
            [
                ...body.html,
                `<br><small>[Manage notifications](${settings})</small>`,
            ].join('\n\n'),
            [],
            [title, ...body.text, `Manage notifications: ${settings}`].join(
                '\n\n',
            ),
        );
        return { status: 'sent' };
    }

    private getUrl(path: string): string {
        return new URL(path, this.siteUrl).href;
    }

    private renderLink({ link }: NotificationContent) {
        const url = this.getUrl(link.path);
        return {
            html: `[${link.label}](${url})`,
            text: `${link.label}: ${url}`,
        };
    }

    private renderOne(content: NotificationContent) {
        const location = getLocation(content.subject);
        const link = this.renderLink(content);
        return {
            html: [
                `<p><strong>${toHtml(location)}</strong></p>`,
                `<blockquote>${toHtml(content.body)}</blockquote>`,
                link.html,
            ],
            text: [location, content.body, link.text],
        };
    }

    private renderMany(contents: NotificationContents) {
        const groups = groupByPlace(contents).map((group) => ({
            name: group.name,
            items: group.contents.map((content) => ({
                heading: getActionInPart(content),
                body: content.body,
                link: this.renderLink(content),
            })),
        }));
        return {
            html: groups.flatMap(({ name, items }, index) => [
                ...(index > 0 ? ['<hr>'] : []),
                `<h3>${toHtml(name)}</h3>`,
                ...items.flatMap(({ heading, body, link }) => [
                    `<p><strong>${toHtml(heading)}</strong></p>`,
                    `<blockquote>${toHtml(body)}</blockquote>`,
                    `${link.html}<br><br>`,
                ]),
            ]),
            text: groups.flatMap(({ name, items }) => [
                name,
                ...items.map(({ heading, body, link }) =>
                    [heading, body, link.text].join('\n'),
                ),
            ]),
        };
    }
}
