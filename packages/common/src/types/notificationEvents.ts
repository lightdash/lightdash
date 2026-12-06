import { z } from 'zod';
import { NotificationCategory } from './notificationPreferences';

/** What a notification can be about: the ids an event holds, and what is loaded from them. */
const subjectKinds = {
    dashboardTile: {
        ref: z.object({
            kind: z.literal('dashboardTile'),
            dashboardUuid: z.string(),
            dashboardTileUuid: z.string(),
        }),
        loaded: z.object({
            organizationUuid: z.string(),
            projectUuid: z.string(),
            dashboardName: z.string(),
            tileName: z.string().nullable(),
            tabUuid: z.string().nullable(),
        }),
    },
};

export type NotificationSubjectKind = keyof typeof subjectKinds;

export type NotificationSubjectRef<
    K extends NotificationSubjectKind = NotificationSubjectKind,
> = { [Kind in K]: z.infer<(typeof subjectKinds)[Kind]['ref']> }[K];

export type NotificationSubject<
    K extends NotificationSubjectKind = NotificationSubjectKind,
> = {
    [Kind in K]: NotificationSubjectRef<Kind> &
        z.infer<(typeof subjectKinds)[Kind]['loaded']>;
}[K];

/** Unique within the event type, so that handling an event twice notifies once. */
export const notificationEventKeySchema = z
    .string()
    .brand<'NotificationEventKey'>();

export type NotificationEventKey = z.infer<typeof notificationEventKeySchema>;

const defineEvent = <
    Category extends NotificationCategory,
    Type extends string,
    SubjectRef extends z.ZodObject,
    const Reasons extends readonly string[],
    Source extends z.ZodRawShape,
>(event: {
    category: Category;
    type: Type;
    subject: SubjectRef;
    reasons: Reasons;
    source: Source;
}) =>
    z.object({
        category: z.literal(event.category),
        type: z.literal(event.type),
        eventKey: notificationEventKeySchema,
        organizationUuid: z.string(),
        projectUuid: z.string(),
        actorUserUuid: z.string(),
        subject: event.subject,
        source: z.object(event.source),
        /** User uuid to the reason they are notified. */
        recipients: z.record(z.string(), z.enum(event.reasons)),
    });

/** Events hold only ids, because they are queued: content is loaded when they are handled. */
const notificationEvents = {
    [NotificationCategory.COMMENTS]: [
        defineEvent({
            category: NotificationCategory.COMMENTS,
            type: 'created',
            subject: subjectKinds.dashboardTile.ref,
            reasons: ['mention', 'participant'],
            source: { commentUuid: z.string() },
        }),
    ],
} satisfies Record<NotificationCategory, z.ZodObject[]>;

export const notificationEventSchema = z.union(
    Object.values(notificationEvents).flat(),
);

export type NotificationEvent<
    C extends NotificationCategory = NotificationCategory,
> = Extract<z.infer<typeof notificationEventSchema>, { category: C }>;

export type NotificationReason<
    C extends NotificationCategory = NotificationCategory,
> = NotificationEvent<C>['recipients'][string];
