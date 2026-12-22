import type { SessionUser } from '@lightdash/common';
import { JSDOM } from 'jsdom';
import * as nodemailer from 'nodemailer';
import EmailClient from '../../../clients/EmailClient/EmailClient';
import { lightdashConfigWithBasicSMTP } from '../../../clients/EmailClient/EmailClient.mock';
import { EmailChannel } from './EmailChannel';
import type { NotificationContent } from './NotificationChannel';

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
        fileStorageClient: { getFileStream: vi.fn() },
        lightdashConfig: lightdashConfigWithBasicSMTP,
    }),
    siteUrl: 'https://analytics.example.com/',
});

const sendAndOpen = async (content: NotificationContent) => {
    await expect(channel.send(recipient, content)).resolves.toEqual({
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

    it.each([
        ['unverified', { isEmailVerified: false }],
        ['inactive', { isActive: false }],
    ])('skips a recipient who is %s', async (_, change) => {
        await expect(
            channel.send({ ...recipient, ...change }, item),
        ).resolves.toMatchObject({ status: 'skipped' });
        expect(outbox).toEqual([]);
    });
});
