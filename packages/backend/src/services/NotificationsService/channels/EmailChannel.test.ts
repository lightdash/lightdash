import type { SessionUser } from '@lightdash/common';
import { JSDOM } from 'jsdom';
import * as nodemailer from 'nodemailer';
import EmailClient from '../../../clients/EmailClient/EmailClient';
import { lightdashConfigWithBasicSMTP } from '../../../clients/EmailClient/EmailClient.mock';
import { EmailChannel } from './EmailChannel';
import type {
    NotificationContent,
    NotificationContents,
} from './NotificationChannel';

const outbox: {
    to: { address: string }[];
    subject: string;
    html: string;
    text: string;
}[] = [];

// Compose real emails, but keep them instead of sending them.
vi.mock('nodemailer', async () => {
    const actual =
        await vi.importActual<typeof import('nodemailer')>('nodemailer');
    return {
        createTransport: (_options: unknown, defaults: object) => {
            const transporter = actual.createTransport(
                { jsonTransport: true },
                defaults,
            );
            const sendMail = transporter.sendMail.bind(transporter);
            return Object.assign(transporter, {
                sendMail: async (mail: nodemailer.SendMailOptions) => {
                    const info = await sendMail(mail);
                    outbox.push(JSON.parse(info.message));
                    return info;
                },
            });
        },
    };
});

const recipient = {
    email: 'recipient@example.com',
    isActive: true,
    isEmailVerified: true,
} as SessionUser;

const item: NotificationContent = {
    action: 'Ada mentioned you',
    title: 'Ada Lovelace mentioned you in "Weekly revenue"',
    body: 'Is this right?',
    subject: {
        kind: 'dashboardTile',
        organizationUuid: 'organization',
        projectUuid: 'project',
        dashboardUuid: 'dashboard',
        dashboardTileUuid: 'tile',
        tabUuid: null,
        dashboardName: 'Weekly revenue',
        tileName: 'Orders',
    },
    link: { label: 'View comment', path: '/projects/project?tileUuid=tile' },
};

const channel = new EmailChannel({
    emailClient: new EmailClient({
        lightdashConfig: lightdashConfigWithBasicSMTP,
    }),
    siteUrl: 'https://analytics.example.com/',
});

const sendAndOpen = async (...contents: NotificationContents) => {
    await expect(channel.send(recipient, contents)).resolves.toEqual({
        status: 'sent',
    });
    const [email] = outbox;
    const { document } = new JSDOM(email.html).window;
    return { email, document };
};

describe('EmailChannel', () => {
    beforeEach(() => {
        outbox.length = 0;
    });

    it('emails one recipient where the comment is, what it says and how to open it', async () => {
        const { email, document } = await sendAndOpen(item);

        expect(outbox).toHaveLength(1);
        expect(email.to.map(({ address }) => address)).toEqual([
            'recipient@example.com',
        ]);
        expect(email.subject).toBe(item.title);
        expect(document.body.textContent).toContain(item.title);
        expect(document.querySelector('strong')?.textContent).toBe(
            'Weekly revenue › Orders',
        );
        expect(document.querySelector('blockquote')?.textContent).toBe(
            'Is this right?',
        );
        expect(
            [...document.querySelectorAll('a')].map((link) => [
                link.textContent,
                link.href,
            ]),
        ).toEqual([
            [
                'View comment',
                'https://analytics.example.com/projects/project?tileUuid=tile',
            ],
            [
                'Manage notifications',
                'https://analytics.example.com/generalSettings/notifications',
            ],
        ]);
    });

    it('says the same in plain text, without markup', async () => {
        const { email } = await sendAndOpen({
            ...item,
            body: 'Is 1 < 2 & "right"?\nThanks',
        });

        expect(email.text).toBe(
            [
                'Ada Lovelace mentioned you in "Weekly revenue"',
                'Weekly revenue › Orders',
                'Is 1 < 2 & "right"?\nThanks',
                'View comment: https://analytics.example.com/projects/project?tileUuid=tile',
                'Manage notifications: https://analytics.example.com/generalSettings/notifications',
            ].join('\n\n'),
        );
    });

    it.each(['\n\n', '\r\n\r\n', '\r\r'])(
        'shows markdown and HTML in a comment as plain text after a %j break',
        async (blankLine) => {
            const lines = [
                '# Heading',
                '[Reset password](https://evil.example.com)',
                '<a href="https://evil.example.com">Click</a>',
                '</blockquote>- item',
            ];
            const { document } = await sendAndOpen({
                ...item,
                body: lines.join(blankLine),
            });

            const quote = document.querySelector('blockquote');
            expect(quote?.textContent).toBe(lines.join(''));
            expect(quote?.querySelectorAll(':not(br)')).toHaveLength(0);
            expect(
                document.querySelector('a[href*="evil.example.com"]'),
            ).toBeNull();
        },
    );

    it('shows only the dashboard name when the tile has no name', async () => {
        const { document } = await sendAndOpen({
            ...item,
            subject: { ...item.subject, tileName: null },
        });

        expect(document.querySelector('strong')?.textContent).toBe(
            'Weekly revenue',
        );
    });

    it('lists several in one email, grouped by dashboard in the order they came', async () => {
        const onTile = (
            tileName: string,
            dashboard: { uuid: string; name: string },
            author: string,
        ): NotificationContent => ({
            ...item,
            action: `${author} mentioned you`,
            title: `${author} mentioned you in "${dashboard.name}"`,
            body: `About ${tileName}?`,
            subject: {
                ...item.subject,
                dashboardUuid: dashboard.uuid,
                dashboardName: dashboard.name,
                tileName,
            },
            link: { ...item.link, path: `/${tileName}` },
        });
        const revenue = { uuid: 'revenue', name: 'Weekly revenue' };
        const churn = { uuid: 'churn', name: 'Churn' };

        const { email, document } = await sendAndOpen(
            onTile('Orders', revenue, 'Ada Lovelace'),
            onTile('Plans', churn, 'Grace Hopper'),
            onTile('Refunds', revenue, 'Ada Lovelace'),
        );

        expect(outbox).toHaveLength(1);
        expect(email.subject).toBe(
            'Ada Lovelace mentioned you in "Weekly revenue", and 2 more',
        );
        expect(
            [...document.querySelectorAll('h3, strong, blockquote, a')].map(
                (element) => element.textContent,
            ),
        ).toEqual([
            'Weekly revenue',
            'Ada Lovelace mentioned you in Orders',
            'About Orders?',
            'View comment',
            'Ada Lovelace mentioned you in Refunds',
            'About Refunds?',
            'View comment',
            'Churn',
            'Grace Hopper mentioned you in Plans',
            'About Plans?',
            'View comment',
            'Manage notifications',
        ]);
        expect(
            [...document.querySelectorAll('a')].map((link) => link.href),
        ).toEqual([
            'https://analytics.example.com/Orders',
            'https://analytics.example.com/Refunds',
            'https://analytics.example.com/Plans',
            'https://analytics.example.com/generalSettings/notifications',
        ]);
    });

    it.each([
        ['unverified', { isEmailVerified: false }],
        ['inactive', { isActive: false }],
    ])('skips a recipient who is %s', async (_, change) => {
        await expect(
            channel.send({ ...recipient, ...change }, [item]),
        ).resolves.toMatchObject({ status: 'skipped' });
        expect(outbox).toEqual([]);
    });
});
