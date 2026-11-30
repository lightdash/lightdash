# In-app notifications

Use the notification bell when a backend feature has a message for a particular person. Standard notices share a title, a plain-text message and an optional link. The bell handles unread state and navigation for every producer.

## Send a notice

Inject `NotificationsModel` into the service that owns the event. For example, an AI agent job that has already checked the recipient's access to its result could call:

```ts
await notificationsModel.createInAppNotification({
    organizationUuid,
    userUuid: requestedByUserUuid,
    eventKey: `ai-analysis-ready:${analysisRunUuid}`,
    title: 'Your analysis is ready',
    message: 'Open the conversation to see the result.',
    path: conversationPath,
});
```

Pass `severity: 'warning'` to display a warning icon in the inbox.

Build the path from the application's route and canonical identifiers. Supply a root-relative path, including any query string, or `null` for an informational notice. The bell only navigates to internal paths. The All tab shows the latest notices first. Unread filters the same list, and each page shows up to 20 notices. Mark all as read applies to every page. Clicking a notice marks it read. The destination still checks the user's access when it opens.

## Choose the recipient and event key

The producer decides who may see the **message itself**. Resolve the recipient in the event's organization before writing. The bell shows the signed-in user their notices for the current organization. An AI analysis can go to the user who requested it. A paused Sheets sync uses its existing verified owner, service-account creator, or admin fallback.

Use a stable, feature-prefixed event key. A job replay with the same organization, user and key preserves the original item, timestamp and read state. Use a new key for a new occurrence. To notify several authorized recipients, call the same method once per recipient with the same event key.

## Delivery and retries

The call writes directly to the existing notifications table. The bell polls for new items every three minutes. If notice delivery needs to survive a worker crash, the producer owns that retry boundary. For example, Sheets enqueues a bell job in the same database transaction that pauses the sync. The worker can retry the write independently of email and Slack.

For a new title/message/link notice, add the producer call and test its recipient, event key, copy and destination. The existing AI review and dashboard comment types still support their specialized actions. A producer using the standard notice needs no new notification type, endpoint or menu component.

## Scheduled Sheets warnings

A recurring Sheets upload can fail because its BigQuery source table is missing. `SchedulerDeliveryError.consecutiveFailurePolicy` recognizes the warehouse error `Bigquery warehouse error: notFound - Not found: Table <project>:<dataset>.<table> was not found in location <location>`. The worker checks `cronScheduledAt` to limit these notices to scheduled runs. A manual **Send now** skips this warning. [Error classifier](../packages/backend/src/scheduler/SchedulerDeliveryError.ts) · [Sheets upload worker](../packages/backend/src/scheduler/SchedulerWorker.ts)

If the scheduled run exhausts its upload attempts with a missing-table error, the worker sends the table and location to the recipient’s bell with a link to the sync. A run that recovers during retries stays silent. The event key is `sheets-warning:<scheduler UUID>:<cron occurrence>`, so replaying the same run preserves the original notice. The warning is best effort. If the inbox write fails, the worker logs it and continues handling the original upload error. [Notification routing](../packages/backend/src/services/SchedulerService/SheetsFailureNotifications.ts)

The error classifier sets the pause threshold in scheduled runs for each supported recoverable error. For a missing BigQuery table the threshold is five. Permanent Sheets errors still pause on the first attempt. The scheduler checks terminal outcomes in its existing run history. A success, a different error, a skipped occurrence or a schedule edit starts the count over. The fifth run sends the usual automatic-pause notice with the stored reason. The paused sync appears under **Needs attention**, and its editor shows the reason.
