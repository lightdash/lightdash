# Notifications

A feature calls `raise` with an event. A worker job loads the content and, for each
recipient, writes to the in-app channel first, then leaves a waiting message on each
channel that is on. When the channel's digest window closes, a second job sends the
recipient's waiting messages together.
Vocabulary is in `docs/notifications/CONTEXT.md`; why channels render by subject
kind, not category, is in
`docs/adr/0002-notification-channels-render-by-subject-kind.md`; why
in-app always comes first is in
`docs/adr/0003-the-in-app-notification-is-the-record.md`.

## Rules

- **Events hold ids.** Content is loaded when the job runs, so edits, deletions
  and lost access count.
- **A category is something that happened.** Content, such as a dashboard, is
  only ever a subject.
- **The category decides the words and the link. The channel decides the look,**
  by switching on the subject kind.
- **The module decides whether a message is sent.** It applies preferences and
  asks the loaders' `canView`; features raise for everyone involved.
- **Access is the feature's own rule.** `canView` mirrors the check that guards
  the same content in the product. A recipient must pass both the subject's and
  the category's.
- **The in-app item is the record.** It holds the reason and the read state,
  and messages carry its id. Someone who cannot view the content gets neither.
  `notification_messages.notification_uuid` has no foreign key yet, because the
  release that added the table sent messages without writing a notification.
- **Sends are at most once.** A message is claimed before it is sent, because a
  second email is worse than a missing one. Loading and access checks go before the
  claim, so the job can retry them. A message left at `sending` was interrupted
  after `claimed_at` and may have arrived; messages claimed together share it.
- **Channels send digests.** A channel declares its window as data
  (`digestWindowMinutes`). It opens with the recipient's first waiting message and
  does not move when more arrive, because the job key keeps the first run time.
  A job that runs late sends only that window, then sets the next job's run time
  from the oldest message left, even if a later message already queued one;
  one that runs early, after a retry or clock drift, waits for the window to close.
  The digest job loads every message again and checks the preferences again, so
  an edit, a deletion or an opt-out inside the window counts; access is checked
  only when the event is handled. A message that arrives while a digest is being
  sent waits for the next one. A message whose job could not be queued waits for
  the recipient's next one.
- **`raise` is not transactional.** An event is lost if the process stops between
  saving the content and queueing the job. Accepted, because no notification here
  is critical; one that is needs its job queued in the same transaction.

## Adding to it

Edit the types in common first, then work through the compiler errors:
`pnpm -F common build && pnpm -F '...@lightdash/common' typecheck`.

### Category

1. Add it to `NotificationCategory`, and its first event type to the registry in
   `packages/common/src/types/notificationEvents.ts`.
2. Write its loader next to the feature that owns it, like
   `CommentService/createCommentNotificationLoader.ts`, and register it in
   `ServiceRepository`.
3. Call `raise` after the content is saved.

Done when tests show a recipient getting the right words and link, and someone who
lost access getting nothing. The compiler forces the first two steps. The
preferences APIs list the category as soon as the enum has it, so ship all three
together.

### Event type

Add a `defineEvent` to the registry and raise it with an `eventKey` that is unique
within the event type, such as the id of the new comment: a recipient hears about
each key once per channel. Done when the category's loader words each type; the
compiler accepts a loader that ignores `event.type`.

### Reason

Add it to the event type's `reasons`. Done when the category's loader words it and
`MESSAGE_CHANNELS` says which channels it is sent on; an empty list means in-app
only. The compiler forces both.

### Subject kind

1. Add it to `subjectKinds`: `ref` is what an event stores, `loaded` is what
   channels may show.
2. Write its loader in `subjects/` and register it in `ServiceRepository`.
3. Add a case to every channel.

Done when a test shows that someone who cannot see the content gets nothing. The compiler forces
all three steps.

### Channel

Add it to `NotificationChannelId`. It is switchable unless `SwitchableChannelId`
excludes it, as it does in-app. Implement `SwitchableChannel` in `channels/`, choose
its default in `NotificationPreferencesModel` and register it in
`ServiceRepository`. `send` gets the recipient's contents in order; one content
should read like a single notification. Done when its tests show the title, body,
link, every subject kind and a link to `NOTIFICATION_SETTINGS_PATH`, for one
content and for several, and that markup typed by a user stays text. The compiler does not notice a channel that ignores a content field, so
check every channel when you add one.

## Changing the event shape

Jobs queued by the previous version, and events stored on waiting messages, are
parsed against the new registry; a job that does not match is dropped and a message
is skipped as `unknown_event`. Add a field as optional, or accept losing what is queued
during the deploy. The reverse also happens: the previous version drops an event it
does not know, such as one with a new reason. Rename the task
(`SCHEDULER_TASKS.NOTIFY_RECIPIENTS`) to keep such jobs for the new version.
