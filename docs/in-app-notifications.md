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

For a new title/message/link notice, add the producer call and test its recipient, event key, copy and destination. The existing AI review type still supports its specialized actions, and comment notices from before comments used the standard notice keep their own type. A producer using the standard notice needs no new notification type, endpoint or menu component.

## Scheduled Sheets warnings

During a recurring Sheets upload, two errors use the consecutive-failure policy:

| Error | What the recipient sees |
| --- | --- |
| BigQuery reports that a source table was not found in its location | The table and location from the warehouse error. |
| Query compilation reports an unknown metric or dimension ID | The field ID and instructions to restore the field or update the saved content or sync filters. |

One scheduled run counts once, after its final upload attempt fails. For the same error, runs one through four each send one bell warning with a link to the sync. On the fifth consecutive failure, the worker pauses the sync and sends the automatic-pause notice. The paused sync appears under **Needs attention**, and its editor shows the stored reason. A successful retry stays silent. Manual **Send now** runs do not contribute to the streak. [Sheets upload worker](../packages/backend/src/scheduler/SchedulerWorker.ts)

The scheduler reads terminal outcomes from its existing run history. A success, a different error (including a different field or table), a skipped occurrence or a schedule edit breaks the streak. The warning event key is `sheets-warning:<scheduler UUID>:<cron occurrence>`. Replaying an occurrence preserves the original bell item. Warning delivery is best effort. If the inbox write fails, the worker logs it and continues handling the upload error. [Notification routing](../packages/backend/src/services/SchedulerService/SheetsFailureNotifications.ts)

To cover another error, choose its stage and policy in `getDeliveryErrorPolicy`. For example, a missing field during preparation pauses immediately, while the specific unknown metric or dimension during upload gets the five-run threshold. Each consecutive-failure rule supplies its own threshold, warning and pause reason. [Error classifier](../packages/backend/src/scheduler/SchedulerDeliveryError.ts)
