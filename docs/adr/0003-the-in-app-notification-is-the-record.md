# The in-app notification is the record of a notification

In-app is not a channel like email. Every notification is written as an in-app
item first, with its reason and read state, and a message on any other channel
carries that item's id. So there is always one place that says who was told
what and why, and nothing that decides about channels, such as a preference,
can switch it off.

## Considered options

- A separate record, with in-app as one more channel: rejected, because users
  were promised that everything is behind the bell. A channel can be switched
  off, skipped or fail, and the read state would exist twice.
- In-app as a channel with a rule that it is always on: rejected, because the
  rule would have to hold in every preference, API and settings page instead of
  in one type.
