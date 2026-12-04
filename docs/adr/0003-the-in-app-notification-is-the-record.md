# The in-app channel holds the record of a notification

In-app is the channel that is always written first. Its item is the record of
the notification: it holds the reason and the read state, and a message on any
other channel carries its id. People were promised that everything is behind
the bell, so in-app cannot be switched off. `SwitchableChannelId` leaves it out,
and preferences, their APIs and the settings pages only accept that type.

## Considered options

- A separate record, with in-app as one more switchable channel: rejected,
  because the item could then be switched off, skipped or fail, and the read
  state would exist twice.
- In-app outside the channels: rejected, because rendering for the bell then
  lives in the module, away from every other way a notification is shown.
