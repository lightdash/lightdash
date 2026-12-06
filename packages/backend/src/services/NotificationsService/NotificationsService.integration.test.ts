import { Ability } from '@casl/ability';
import {
    ApiNotificationResourceType,
    DashboardTileTypes,
    ForbiddenError,
    InvalidUser,
    NotFoundError,
    NotificationCategory,
    NotificationChannelId,
    notificationEventKeySchema,
    ParameterError,
    SEED_ORG_1,
    SEED_ORG_1_ADMIN,
    SEED_ORG_1_EDITOR,
    SEED_ORG_1_VIEWER,
    SEED_ORG_2,
    type DashboardDAO,
    type HandleNotificationEventPayload,
    type LightdashUser,
    type NotificationDigestKey,
    type NotificationEvent,
    type NotificationPreference,
    type PossibleAbilities,
    type SessionAccount,
    type SessionUser,
} from '@lightdash/common';
import { uniqBy } from 'es-toolkit/compat';
import knex, { type Knex } from 'knex';
import { fromSession } from '../../auth/account/account';
import { defaultSessionUser } from '../../auth/account/account.mock';
import { NotificationPreferencesTableName } from '../../database/entities/notificationPreferences';
import {
    NotificationMessagesTableName,
    NotificationsTableName,
} from '../../database/entities/notifications';
import { UserTableName } from '../../database/entities/users';
import { NotificationPreferencesModel } from '../../models/NotificationPreferencesModel';
import { NotificationsModel } from '../../models/NotificationsModel/NotificationsModel';
import { createCommentNotificationLoader } from '../CommentService/createCommentNotificationLoader';
import { SpacePermissionService } from '../SpaceService/SpacePermissionService';
import { InAppChannel } from './channels/InAppChannel';
import type {
    NotificationContent,
    NotificationContents,
    SwitchableChannel,
} from './channels/NotificationChannel';
import { NotificationsService } from './NotificationsService';
import { createDashboardTileLoader } from './subjects/createDashboardTileLoader';

const ORGANIZATION = SEED_ORG_1.organization_uuid;
const AUTHOR = SEED_ORG_1_ADMIN.user_uuid;
const EDITOR = SEED_ORG_1_EDITOR.user_uuid;
const VIEWER = SEED_ORG_1_VIEWER.user_uuid;

const accountIn = (
    organizationUuid: string,
    { canManage }: { canManage: boolean },
): SessionAccount =>
    fromSession(
        {
            ...defaultSessionUser,
            organizationUuid,
            ability: new Ability<PossibleAbilities>(
                canManage
                    ? [{ subject: 'Organization', action: 'manage' }]
                    : [],
            ),
        },
        'session-cookie',
    );

const admin = accountIn(ORGANIZATION, { canManage: true });

const accountOf = (userUuid: string): SessionAccount =>
    fromSession(
        { ...defaultSessionUser, organizationUuid: ORGANIZATION, userUuid },
        'session-cookie',
    );

const commentEmails = (enabled: boolean): NotificationPreference => ({
    category: NotificationCategory.COMMENTS,
    channel: NotificationChannelId.EMAIL,
    enabled,
});

const commentNotifying = (
    recipients: NotificationEvent<NotificationCategory.COMMENTS>['recipients'],
): NotificationEvent<NotificationCategory.COMMENTS> => ({
    category: NotificationCategory.COMMENTS,
    type: 'created',
    eventKey: notificationEventKeySchema.parse('comment'),
    organizationUuid: ORGANIZATION,
    projectUuid: 'project',
    actorUserUuid: AUTHOR,
    subject: {
        kind: 'dashboardTile',
        dashboardUuid: 'dashboard',
        dashboardTileUuid: 'tile',
    },
    source: { commentUuid: 'comment' },
    recipients,
});

const commentMentioning = (...userUuids: string[]) =>
    commentNotifying(
        Object.fromEntries(userUuids.map((userUuid) => [userUuid, 'mention'])),
    );

const createDashboard = (tabUuid: string | undefined) =>
    ({
        uuid: 'dashboard',
        name: 'Weekly revenue',
        organizationUuid: ORGANIZATION,
        projectUuid: 'project',
        spaceUuid: 'space',
        tiles: [
            {
                uuid: 'tile',
                type: DashboardTileTypes.SAVED_CHART,
                properties: {
                    title: '',
                    savedChartUuid: 'chart',
                    chartName: 'Orders',
                },
                x: 0,
                y: 0,
                w: 1,
                h: 1,
                tabUuid,
            },
        ],
    }) as Partial<DashboardDAO> as DashboardDAO;

const spacePermissionService = {
    canNonActorView: SpacePermissionService.prototype.canNonActorView,
    resolveAccess: async () => ({
        organizationUuid: ORGANIZATION,
        projectUuid: 'project',
        inheritsFromOrgOrProject: true,
        access: [],
        admins: [],
        directOnly: false,
    }),
};

class RecordingChannel implements SwitchableChannel {
    readonly digestWindowMinutes = 5;

    available = true;

    failsFor: string | null = null;

    whileSending: (() => Promise<void>) | null = null;

    sent: { userUuid: string; contents: NotificationContent[] }[] = [];

    async isAvailable() {
        return this.available;
    }

    async send({ userUuid }: SessionUser, contents: NotificationContents) {
        if (userUuid === this.failsFor) throw new Error('Mailbox is full');
        const { whileSending } = this;
        this.whileSending = null;
        await whileSending?.();
        this.sent.push({ userUuid, contents });
        return { status: 'sent' as const };
    }
}

let database: Knex;
let transaction: Knex.Transaction;
let service: NotificationsService;
let channel: RecordingChannel;
let queuedJobs: HandleNotificationEventPayload[];
let digests: {
    key: NotificationDigestKey;
    runAt: Date;
    mode: 'join' | 'set';
}[];
let queueIsDown: boolean;
let dashboard: DashboardDAO;
let deleted: { comment: boolean; dashboard: boolean };
let withoutAccess: Map<string, 'Space' | 'DashboardComments'>;

beforeAll(() => {
    if (!process.env.PGDATABASE && !process.env.PGCONNECTIONURI) {
        throw new Error('Set a seeded PostgreSQL database for this test');
    }
    database = knex({
        client: 'pg',
        connection: process.env.PGCONNECTIONURI ?? {
            host: process.env.PGHOST,
            port: Number(process.env.PGPORT ?? 5432),
            user: process.env.PGUSER,
            password: process.env.PGPASSWORD,
            database: process.env.PGDATABASE,
        },
        pool: { min: 0, max: 1 },
    });
});

beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    transaction = await database.transaction();
    await transaction(NotificationsTableName).delete();
    channel = new RecordingChannel();
    queuedJobs = [];
    digests = [];
    queueIsDown = false;
    dashboard = createDashboard('tab');
    deleted = { comment: false, dashboard: false };
    withoutAccess = new Map();
    service = new NotificationsService({
        notificationsModel: new NotificationsModel({ database: transaction }),
        notificationPreferencesModel: new NotificationPreferencesModel({
            database: transaction,
        }),
        schedulerClient: {
            scheduleTask: async (_task, payload) => {
                if (queueIsDown) throw new Error('Queue is down');
                queuedJobs.push(payload as HandleNotificationEventPayload);
                return { jobId: 'job' };
            },
            scheduleNotificationDigest: async (key, runAt, mode) => {
                digests.push({ key, runAt, mode });
                return { jobId: 'digest' };
            },
        },
        userModel: {
            findSessionUserAndOrgByUuid: async (userUuid) => {
                const user = await transaction(UserTableName)
                    .where('user_uuid', userUuid)
                    .first();
                if (!user) throw new InvalidUser('Deleted');
                return {
                    ...defaultSessionUser,
                    userUuid,
                    ability: new Ability<PossibleAbilities>(
                        (['Space', 'DashboardComments'] as const)
                            .filter(
                                (subject) =>
                                    withoutAccess.get(userUuid) !== subject,
                            )
                            .map((subject) => ({ subject, action: 'view' })),
                    ),
                };
            },
        },
        loaders: {
            subjects: {
                dashboardTile: createDashboardTileLoader({
                    dashboardModel: {
                        getByIdOrSlug: async () => {
                            if (deleted.dashboard)
                                throw new NotFoundError('Deleted');
                            return dashboard;
                        },
                    },
                    spacePermissionService,
                }),
            },
            categories: {
                [NotificationCategory.COMMENTS]:
                    createCommentNotificationLoader({
                        commentModel: {
                            getComment: async () => {
                                if (deleted.comment)
                                    throw new NotFoundError('Deleted');
                                return {
                                    userUuid: AUTHOR,
                                    dashboardTileUuid: 'tile',
                                    replyTo: null,
                                    mentions: [],
                                    text: 'Is this right?',
                                };
                            },
                        },
                        userModel: {
                            getUserDetailsByUuid: async () =>
                                ({
                                    firstName: 'Ada',
                                    lastName: 'Lovelace',
                                }) as LightdashUser,
                        },
                    }),
            },
        },
        channels: {
            [NotificationChannelId.IN_APP]: new InAppChannel({
                notificationsModel: new NotificationsModel({
                    database: transaction,
                }),
            }),
            [NotificationChannelId.EMAIL]: channel,
        },
    });
});

afterEach(async () => {
    vi.useRealTimers();
    await transaction?.rollback();
});

afterAll(async () => {
    await database?.destroy();
});

describe('organization notification preferences', () => {
    const preferences = (enabled: boolean, available = true) => [
        { ...commentEmails(enabled), available },
    ];

    it('are off until an admin turns them on, for that organization only', async () => {
        expect(await service.getOrganizationPreferences(admin)).toEqual(
            preferences(false),
        );

        await service.updateOrganizationPreference(admin, commentEmails(true));

        expect(await service.getOrganizationPreferences(admin)).toEqual(
            preferences(true),
        );
        expect(
            await service.getOrganizationPreferences(
                accountIn(SEED_ORG_2.organization_uuid, { canManage: true }),
            ),
        ).toEqual(preferences(false));
    });

    it('keep one row when the same preference is saved again', async () => {
        await service.updateOrganizationPreference(admin, commentEmails(true));

        expect(
            await service.updateOrganizationPreference(
                admin,
                commentEmails(false),
            ),
        ).toEqual(preferences(false));
        expect(
            await transaction(NotificationPreferencesTableName).where({
                organization_uuid: ORGANIZATION,
            }),
        ).toHaveLength(1);
    });

    it.each([
        { scope: 'every reason', reason: null },
        { scope: 'one reason', reason: 'mention' as const },
    ])('cannot be stored twice for $scope', async ({ reason }) => {
        const insert = () =>
            transaction(NotificationPreferencesTableName).insert({
                category: NotificationCategory.COMMENTS,
                reason,
                scope_type: 'organization',
                scope_uuid: ORGANIZATION,
                organization_uuid: ORGANIZATION,
                channel: NotificationChannelId.EMAIL,
                enabled: true,
            });
        await insert();

        await expect(insert()).rejects.toThrow('duplicate key');
    });

    it('say when the channel is not available', async () => {
        channel.available = false;

        expect(await service.getOrganizationPreferences(admin)).toEqual(
            preferences(false, false),
        );
    });

    it('can only be read and changed by someone who manages the organization', async () => {
        const member = accountIn(ORGANIZATION, { canManage: false });

        await expect(
            service.getOrganizationPreferences(member),
        ).rejects.toThrow(ForbiddenError);
        await expect(
            service.updateOrganizationPreference(member, commentEmails(true)),
        ).rejects.toThrow(ForbiddenError);
        expect(await service.getOrganizationPreferences(admin)).toEqual(
            preferences(false),
        );
    });
});

describe('personal notification preferences', () => {
    const setForEveryone = (enabled: boolean) =>
        service.updateOrganizationPreference(admin, commentEmails(enabled));

    const statusFor = async (userUuid: string) =>
        (await service.getUserPreferences(accountOf(userUuid))).map(
            ({ status }) => status,
        );

    it('turn comment emails off and on again for one user only', async () => {
        await setForEveryone(true);

        await service.updateUserPreference(
            accountOf(EDITOR),
            commentEmails(false),
        );
        expect(await statusFor(EDITOR)).toEqual(['off']);
        expect(await statusFor(VIEWER)).toEqual(['on']);

        await service.updateUserPreference(
            accountOf(EDITOR),
            commentEmails(true),
        );
        expect(await statusFor(EDITOR)).toEqual(['on']);
    });

    it.each([true, false])(
        'cannot be changed to %s while the organization has it off',
        async (enabled) => {
            await expect(
                service.updateUserPreference(
                    accountOf(EDITOR),
                    commentEmails(enabled),
                ),
            ).rejects.toThrow(ParameterError);

            await setForEveryone(true);
            expect(await statusFor(EDITOR)).toEqual(['on']);
        },
    );

    it('stay off when an admin turns the organization off and on again', async () => {
        await setForEveryone(true);
        await service.updateUserPreference(
            accountOf(EDITOR),
            commentEmails(false),
        );

        await setForEveryone(false);
        expect(await statusFor(EDITOR)).toEqual(['off_for_organization']);
        await setForEveryone(true);
        expect(await statusFor(EDITOR)).toEqual(['off']);
    });

    it('say when the channel is not available', async () => {
        await setForEveryone(true);
        channel.available = false;

        expect(await statusFor(EDITOR)).toEqual(['channel_unavailable']);
    });

    it('are deleted with the user', async () => {
        await setForEveryone(true);
        await service.updateUserPreference(
            accountOf(EDITOR),
            commentEmails(false),
        );
        const saved = () =>
            transaction(NotificationPreferencesTableName).where({
                scope_uuid: EDITOR,
            });
        expect(await saved()).toHaveLength(1);

        await transaction(UserTableName).where('user_uuid', EDITOR).delete();

        expect(await saved()).toEqual([]);
    });
});

describe('comment notifications', () => {
    const turnOnCommentEmails = () =>
        service.updateOrganizationPreference(admin, commentEmails(true));

    const handleEvents = () =>
        Promise.all(queuedJobs.map((job) => service.handleEvent(job)));

    const closeWindows = () => {
        vi.setSystemTime(Date.now() + 5 * 60_000 + 1_000);
        return Promise.all(
            uniqBy(digests, ({ key }) => JSON.stringify(key)).map(({ key }) =>
                service.sendDigest(key),
            ),
        );
    };

    const runQueuedJobs = async () => {
        await handleEvents();
        await closeWindows();
    };

    const sentTo = () => channel.sent.map(({ userUuid }) => userUuid).sort();

    const storedStatuses = async () =>
        Object.fromEntries(
            (
                await transaction(NotificationMessagesTableName).where({
                    organization_uuid: ORGANIZATION,
                })
            ).map((row) => [row.user_uuid, row.status]),
        );

    const inAppNotificationsOf = (userUuid: string) =>
        service.getNotifications(
            { userUuid, organizationUuid: ORGANIZATION },
            ApiNotificationResourceType.InApp,
        );

    it('are only in-app while the organization preference is off', async () => {
        await service.raise(commentMentioning(EDITOR));
        await runQueuedJobs();

        expect(await inAppNotificationsOf(EDITOR)).toEqual([
            expect.objectContaining({
                viewed: false,
                message: 'Weekly revenue',
                url: '/projects/project/dashboards/dashboard/view/tabs/tab?tileUuid=tile',
                metadata: {
                    title: 'Ada Lovelace mentioned you in Orders',
                    subject: {
                        kind: 'dashboardTile',
                        dashboardUuid: 'dashboard',
                        dashboardTileUuid: 'tile',
                    },
                },
            }),
        ]);
        expect(sentTo()).toEqual([]);
        expect(await storedStatuses()).toEqual({});
    });

    it('sends nothing to someone who turned it off for themselves', async () => {
        await turnOnCommentEmails();
        await service.updateUserPreference(
            accountOf(EDITOR),
            commentEmails(false),
        );
        await service.raise(commentMentioning(EDITOR, VIEWER));
        await runQueuedJobs();

        expect(await inAppNotificationsOf(EDITOR)).toHaveLength(1);
        expect(sentTo()).toEqual([VIEWER]);
        expect(await storedStatuses()).toEqual({ [VIEWER]: 'sent' });
    });

    it('are only in-app for participants, even with emails on', async () => {
        await turnOnCommentEmails();
        await service.raise(
            commentNotifying({ [EDITOR]: 'participant', [VIEWER]: 'mention' }),
        );
        await runQueuedJobs();

        expect(await inAppNotificationsOf(EDITOR)).toEqual([
            expect.objectContaining({
                metadata: expect.objectContaining({
                    title: 'Ada Lovelace commented in Orders',
                }),
            }),
        ]);
        expect(sentTo()).toEqual([VIEWER]);
        expect(await storedStatuses()).toEqual({ [VIEWER]: 'sent' });
    });

    it('appear once and stay read when the event is raised again', async () => {
        await turnOnCommentEmails();
        await service.raise(commentMentioning(EDITOR));
        await runQueuedJobs();
        const [{ notificationId }] = await inAppNotificationsOf(EDITOR);
        await service.updateNotification(EDITOR, notificationId, {
            viewed: true,
        });

        await service.raise(commentMentioning(EDITOR));
        await runQueuedJobs();

        expect(await inAppNotificationsOf(EDITOR)).toEqual([
            expect.objectContaining({ notificationId, viewed: true }),
        ]);
        expect(sentTo()).toEqual([EDITOR]);
    });

    it('are what their messages point at', async () => {
        await turnOnCommentEmails();
        await service.raise(commentMentioning(EDITOR));
        await runQueuedJobs();

        const [{ notificationId }] = await inAppNotificationsOf(EDITOR);
        expect(
            await transaction(NotificationMessagesTableName).where(
                'organization_uuid',
                ORGANIZATION,
            ),
        ).toEqual([
            expect.objectContaining({ notification_uuid: notificationId }),
        ]);
    });

    it('sends one message to each mentioned user', async () => {
        await turnOnCommentEmails();
        await service.raise(commentMentioning(EDITOR, VIEWER));
        await runQueuedJobs();

        expect(sentTo()).toEqual([EDITOR, VIEWER].sort());
        expect(channel.sent.map(({ contents }) => contents.length)).toEqual([
            1, 1,
        ]);
        expect(channel.sent[0].contents[0]).toEqual({
            action: 'Ada Lovelace mentioned you',
            title: 'Ada Lovelace mentioned you in "Weekly revenue"',
            body: 'Is this right?',
            subject: {
                kind: 'dashboardTile',
                organizationUuid: ORGANIZATION,
                projectUuid: 'project',
                dashboardUuid: 'dashboard',
                dashboardTileUuid: 'tile',
                dashboardName: 'Weekly revenue',
                tileName: 'Orders',
                tabUuid: 'tab',
            },
            link: {
                label: 'View comment',
                path: '/projects/project/dashboards/dashboard/view/tabs/tab?tileUuid=tile',
            },
        });
        expect(await storedStatuses()).toEqual({
            [EDITOR]: 'sent',
            [VIEWER]: 'sent',
        });
    });

    it('links to the dashboard itself when the tile has no tab', async () => {
        dashboard = createDashboard(undefined);
        await turnOnCommentEmails();
        await service.raise(commentMentioning(EDITOR));
        await runQueuedJobs();

        expect(channel.sent[0].contents[0].link.path).toBe(
            '/projects/project/dashboards/dashboard/view?tileUuid=tile',
        );
    });

    it('does not send again when the job is retried', async () => {
        await turnOnCommentEmails();
        await service.raise(commentMentioning(EDITOR));
        await runQueuedJobs();
        await runQueuedJobs();

        expect(sentTo()).toEqual([EDITOR]);
        expect(await storedStatuses()).toEqual({ [EDITOR]: 'sent' });
    });

    it('does not count another event type with the same key as a duplicate', async () => {
        await turnOnCommentEmails();
        await service.raise(commentMentioning(EDITOR));
        await runQueuedJobs();
        const { eventKey, category, subject } = commentMentioning(EDITOR);
        await new NotificationsModel({
            database: transaction,
        }).recordNotification({
            organizationUuid: ORGANIZATION,
            userUuid: EDITOR,
            category,
            type: 'deleted',
            eventKey,
            reason: 'mention',
            subject,
            title: 'Ada Lovelace deleted a comment',
            message: 'Weekly revenue',
            path: '/',
        });

        expect(await inAppNotificationsOf(EDITOR)).toHaveLength(2);
    });

    it('does not notify authors who mention themselves', async () => {
        await turnOnCommentEmails();
        await service.raise(commentMentioning(AUTHOR, EDITOR));
        await runQueuedJobs();

        expect(sentTo()).toEqual([EDITOR]);
        expect(await inAppNotificationsOf(AUTHOR)).toEqual([]);
    });

    it.each<[string, () => void]>([
        [
            'the recipient lost access to comments',
            () => {
                withoutAccess.set(EDITOR, 'DashboardComments');
            },
        ],
        [
            "the recipient lost access to the dashboard's space",
            () => {
                withoutAccess.set(EDITOR, 'Space');
            },
        ],
        [
            'the comment was deleted',
            () => {
                deleted.comment = true;
            },
        ],
        [
            'the dashboard was deleted',
            () => {
                deleted.dashboard = true;
            },
        ],
        [
            'the tile was removed',
            () => {
                dashboard = { ...dashboard, tiles: [] };
            },
        ],
    ])('notify nobody when %s before the job runs', async (_, change) => {
        await turnOnCommentEmails();
        await service.raise(commentMentioning(EDITOR));
        change();
        await runQueuedJobs();

        expect(sentTo()).toEqual([]);
        expect(await inAppNotificationsOf(EDITOR)).toEqual([]);
    });

    it.each(['mention', 'participant'] as const)(
        'reach nobody who cannot view the dashboard, when the reason is %s',
        async (reason) => {
            withoutAccess.set(EDITOR, 'Space');
            await service.raise(
                commentNotifying({ [EDITOR]: reason, [VIEWER]: reason }),
            );
            await runQueuedJobs();

            expect(await inAppNotificationsOf(EDITOR)).toEqual([]);
            expect(await inAppNotificationsOf(VIEWER)).toHaveLength(1);
        },
    );

    it('skip the email when the channel is not available', async () => {
        await turnOnCommentEmails();
        channel.available = false;
        await service.raise(commentMentioning(EDITOR));
        await runQueuedJobs();

        expect(await inAppNotificationsOf(EDITOR)).toHaveLength(1);
        expect(sentTo()).toEqual([]);
        expect(await storedStatuses()).toEqual({ [EDITOR]: 'skipped' });
    });

    it('still reaches the other recipients when one send fails', async () => {
        await turnOnCommentEmails();
        channel.failsFor = EDITOR;
        await service.raise(commentMentioning(EDITOR, VIEWER));
        await runQueuedJobs();

        expect(sentTo()).toEqual([VIEWER]);
        expect(await storedStatuses()).toEqual({
            [EDITOR]: 'failed',
            [VIEWER]: 'sent',
        });
    });

    it('leaves no trace of a recipient deleted before the job runs', async () => {
        await turnOnCommentEmails();
        await service.raise(commentMentioning(EDITOR, VIEWER));
        await transaction(UserTableName).where('user_uuid', EDITOR).delete();
        await runQueuedJobs();

        expect(sentTo()).toEqual([VIEWER]);
        expect(await storedStatuses()).toEqual({ [VIEWER]: 'sent' });
    });

    it('drops an event queued by a version that shaped it differently', async () => {
        await turnOnCommentEmails();
        await service.raise(commentMentioning(EDITOR));
        const [{ event, ...job }] = queuedJobs;

        await expect(
            service.handleEvent({
                ...job,
                event: {
                    ...event,
                    recipients: [{ userUuid: EDITOR, reason: 'mention' }],
                },
            }),
        ).resolves.toBeUndefined();
        expect(sentTo()).toEqual([]);
        expect(await storedStatuses()).toEqual({});
    });

    describe('by email', () => {
        const mentionIn = (commentUuid: string, userUuid: string) => ({
            ...commentMentioning(userUuid),
            eventKey: notificationEventKeySchema.parse(commentUuid),
            source: { commentUuid },
        });

        const storedMessages = async () =>
            (
                await transaction(NotificationMessagesTableName)
                    .where({ organization_uuid: ORGANIZATION })
                    .orderBy('status')
            ).map(({ user_uuid, status, status_reason }) => ({
                userUuid: user_uuid,
                status,
                reason: status_reason,
            }));

        beforeEach(turnOnCommentEmails);

        it('wait five minutes from the first, while in-app notifications appear at once', async () => {
            const expectedKey = {
                organizationUuid: ORGANIZATION,
                userUuid: EDITOR,
                channel: NotificationChannelId.EMAIL,
            };
            const before = Date.now();
            await service.raise(mentionIn('first', EDITOR));
            await service.raise(mentionIn('second', EDITOR));
            await handleEvents();

            expect(await inAppNotificationsOf(EDITOR)).toHaveLength(2);
            expect(sentTo()).toEqual([]);
            expect(await storedStatuses()).toEqual({ [EDITOR]: 'waiting' });
            expect(digests).toEqual([
                { key: expectedKey, runAt: expect.any(Date), mode: 'join' },
                { key: expectedKey, runAt: expect.any(Date), mode: 'join' },
            ]);
            const [first] = digests;
            expect(first.runAt.getTime() - before).toBeGreaterThanOrEqual(
                5 * 60_000,
            );
            expect(first.runAt.getTime() - Date.now()).toBeLessThanOrEqual(
                5 * 60_000,
            );
        });

        it('send nothing before the window closes, when the job runs early', async () => {
            await service.raise(mentionIn('first', EDITOR));
            await handleEvents();

            await service.sendDigest(digests[0].key);
            expect(sentTo()).toEqual([]);
            expect(await storedStatuses()).toEqual({ [EDITOR]: 'waiting' });
            expect(digests).toHaveLength(2);

            await closeWindows();
            expect(sentTo()).toEqual([EDITOR]);
        });

        it('go out as one email listing every mention in the window', async () => {
            await Promise.all(
                ['first', 'second', 'third'].map((comment) =>
                    service.raise(mentionIn(comment, EDITOR)),
                ),
            );
            await runQueuedJobs();

            expect(channel.sent).toEqual([
                {
                    userUuid: EDITOR,
                    contents: [
                        expect.objectContaining({ body: 'Is this right?' }),
                        expect.objectContaining({ body: 'Is this right?' }),
                        expect.objectContaining({ body: 'Is this right?' }),
                    ],
                },
            ]);
            expect(await storedMessages()).toEqual(
                Array(3).fill({
                    userUuid: EDITOR,
                    status: 'sent',
                    reason: null,
                }),
            );
        });

        it('put a mention that arrives while sending in the next email', async () => {
            await service.raise(mentionIn('first', EDITOR));
            await runQueuedJobs();
            await service.raise(mentionIn('second', EDITOR));
            await handleEvents();
            channel.whileSending = async () => {
                await service.raise(mentionIn('third', EDITOR));
                await handleEvents();
            };

            await closeWindows();
            expect(await storedMessages()).toEqual([
                { userUuid: EDITOR, status: 'sent', reason: null },
                { userUuid: EDITOR, status: 'sent', reason: null },
                { userUuid: EDITOR, status: 'waiting', reason: null },
            ]);
            await closeWindows();
            await closeWindows();

            expect(channel.sent.map(({ contents }) => contents.length)).toEqual(
                [1, 1, 1],
            );
            expect(await storedStatuses()).toEqual({ [EDITOR]: 'sent' });
        });

        it('leave a mention from after the window closed for the next email, when the job runs late', async () => {
            await service.raise(mentionIn('first', EDITOR));
            await handleEvents();
            await transaction.raw(
                `UPDATE ${NotificationMessagesTableName} SET created_at = now() - interval '6 minutes' WHERE user_uuid = ?`,
                [EDITOR],
            );
            await service.raise(mentionIn('second', EDITOR));
            await handleEvents();

            await closeWindows();
            expect(channel.sent.map(({ contents }) => contents.length)).toEqual(
                [1],
            );
            expect(await storedMessages()).toEqual([
                { userUuid: EDITOR, status: 'sent', reason: null },
                { userUuid: EDITOR, status: 'waiting', reason: null },
            ]);
            const [waiting] = await transaction(
                NotificationMessagesTableName,
            ).where({ user_uuid: EDITOR, status: 'waiting' });
            // Moves a job a later mention may have opened, back to this window's close
            expect(digests[digests.length - 1]).toMatchObject({
                runAt: new Date(waiting.created_at.getTime() + 5 * 60_000),
                mode: 'set',
            });

            await closeWindows();
            expect(channel.sent.map(({ contents }) => contents.length)).toEqual(
                [1, 1],
            );
        });

        it.each<[string, () => Promise<void>, string]>([
            [
                'the recipient turned emails off',
                async () => {
                    await service.updateUserPreference(
                        accountOf(EDITOR),
                        commentEmails(false),
                    );
                },
                'turned_off',
            ],
            [
                'the organization turned emails off',
                async () => {
                    await service.updateOrganizationPreference(
                        admin,
                        commentEmails(false),
                    );
                },
                'turned_off',
            ],
            [
                'the comment was deleted',
                async () => {
                    deleted.comment = true;
                },
                'content_deleted',
            ],
        ])(
            'are skipped when %s during the window',
            async (_, change, reason) => {
                await service.raise(mentionIn('first', EDITOR));
                await handleEvents();
                await change();
                await closeWindows();

                expect(sentTo()).toEqual([]);
                expect(await inAppNotificationsOf(EDITOR)).toHaveLength(1);
                expect(await storedMessages()).toEqual([
                    { userUuid: EDITOR, status: 'skipped', reason },
                ]);
            },
        );
    });

    it('does not fail the caller when the queue is down', async () => {
        queueIsDown = true;

        await expect(
            service.raise(commentMentioning(EDITOR)),
        ).resolves.toBeUndefined();
    });
});
