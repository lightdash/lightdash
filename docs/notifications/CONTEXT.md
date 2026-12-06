# Notifications

> **Status: partly built.** In-app notifications exist: a shared standard one
> (see [in-app notifications](../in-app-notifications.md)), which comments use,
> and a few feature-specific types. Comment mentions can also arrive by email,
> once an admin turns the organization default on, and users can turn those
> emails off for themselves. Those emails arrive as a digest with a five-minute
> window. Participants are notified in-app only, and for now a participant is
> anyone who commented earlier on the same tile of the same dashboard. Owners,
> other channels, destinations and required categories are not built yet.

Telling people that something happened in the product, on the channels they
have agreed to. Any feature can raise a notification event; who hears about
it, where, and how often is decided here, not by the feature.

A scheduled delivery is not a notification: it sends content on a timetable
to targets its creator chose. A scheduled delivery that fails is a
notification event.

## Language

### What happened and who hears about it

**Notification event**:
Something that happened in the product that people may need to know about,
such as a comment being posted or a review being requested. One event can
produce many notifications.
_Avoid_: event (unqualified, collides with analytics events), trigger, activity

**Category**:
An area of things that happen, and the unit that admins and users switch on or
off: comments, content reviews, role changes. Content is never a category: a
dashboard is a subject.
_Avoid_: type, resource type, topic, workflow

**Event type**:
What exactly happened within a category: a comment was created. Admins and
users never choose by event type.
_Avoid_: action, subcategory

**Recipient**:
A user a notification event is addressed to. Always a person, never a shared
place.
_Avoid_: target, subscriber, audience

**Reason**:
Why this recipient hears about this event: they were mentioned, they own the
content, they are an admin. A recipient has exactly one reason per event.
_Avoid_: tagged, role, trigger

**Mention**:
The reason a recipient gets when someone names them with `@` in the text the
event is about. Outside this context say "comment mention"; the AI agent uses
"mention" for pinning content to a prompt.
_Avoid_: tag, tagged

**Participant**:
The reason a recipient gets when they commented earlier in the same thread
and were not mentioned this time. Commenting elsewhere on the same tile does
not make someone a participant.
_Avoid_: commenter, follower, watcher

**Owner**:
The reason a dashboard's owner gets when someone starts a new thread on it.
Replies reach the owner only once they join the thread.
_Avoid_: creator, author, admin

**Subject**:
The piece of content a notification is about, such as one dashboard tile.
_Avoid_: attachment (email files own that word), resource, object, reference

**Subject kind**:
What sort of content a subject is: a dashboard tile, a chart. Every channel
knows how to show each kind, whatever category it appears in.
_Avoid_: subject type, resource type, content type

**Notification**:
What one recipient gets for one notification event. It carries the reason and
whether it has been read, whichever channel it arrived on.
_Avoid_: alert, message, notice

### Where it arrives

**Channel**:
A medium a notification can arrive through: in-app, email, Slack, mobile
push.
_Avoid_: target, integration, provider, "Slack channel" for the medium

**Switchable channel**:
A channel that admins and users can turn on or off: every channel except
in-app.
_Avoid_: optional channel, external channel

**In-app**:
The channel that lists notifications inside the product, behind the bell in
the navigation bar. Every notification arrives here first; its item is the
record of the notification, which messages on other channels point at. It is
the one channel that is not switchable.
_Avoid_: bell notification, inbox

**Message**:
One notification on one channel: the email, the in-app item, the Slack direct
message. A message is sent, skipped, or failed; on a switchable channel it
first waits for its digest. Skipped means deliberately not sent; failed means
it was tried and did not arrive.
_Avoid_: delivery (scheduled deliveries own that word), send, dispatch

**Destination**:
A shared place that receives a category's events for a whole organization or
project, whoever the recipients are, such as a Slack channel. Nobody opts out
of a destination for themselves.
_Avoid_: channel (unqualified), target, recipient

**Digest**:
Several messages for one recipient on one channel, held for a short window
and sent as one.
_Avoid_: batch (scheduled deliveries use it for one run's targets), roll-up,
summary

### Who decides

**Preference**:
Whether a category reaches people on a channel, chosen at one scope: by an
admin for the whole organization, or by a user for themselves.
_Avoid_: setting, subscription, opt-in

**Organization default**:
The organization's preference. Until an admin chooses, the channel's own
default applies; email starts off. A user can turn off what the organization
has on, never the reverse. It only covers the reasons sent on that channel: for
comment emails, mentions.
_Avoid_: org setting, global preference

**Required category**:
A category nobody can switch off, neither by organization default nor by
preference. Role and permission changes are required; everything else is
optional.
_Avoid_: critical, mandatory, system notification
