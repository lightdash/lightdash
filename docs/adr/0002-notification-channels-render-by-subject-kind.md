# Notification channels render by subject kind, never by category

Every notification category produces the same neutral content (a title, a body,
a link and the subject it is about), and channels decide how it looks by the kind
of subject, without knowing the category. Adding a category then touches no
channel and adding a channel touches no category, so the two grow as M + N
instead of M × N. The cost is that every notification on a channel shares one
layout.

## Considered options

- A template per category and channel: rejected, because each new category
  would have to be designed and kept working once per channel. When a category
  has a real need for its own layout on one channel, add an override for that
  pair and keep the neutral content as the default.
