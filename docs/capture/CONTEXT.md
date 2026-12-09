# Capture

How the app turns its own pages into images and PDFs: the headless browser
loads a page as someone, captures it, and the result goes into an export, an
unfurl or a scheduled delivery. Also covers how a capture signs in and what it
may do while the page is open.

## Language

### Captures

**Headless browser**:
The separate browser service that loads app pages for **captures**.
_Avoid_: Browserless, Chrome, headless Chrome

**Capture**:
The **headless browser** loads one page as someone and returns a PNG or PDF.
Image and PDF **exports**, **unfurl** images and image or PDF **scheduled
deliveries** are captures.
_Avoid_: render, screenshot, snapshot, unfurl (for the general concept)

**Capture attempt**:
One try at a **capture**. A failed attempt is followed by a new one, up to a
retry limit; each attempt has its own **capture session**.

**Capture reason**:
Why a **capture** ran: a **scheduled delivery**, an **unfurl**, or an
**export**. Code: `ScreenshotContext`.

**Page type**:
The kind of content a **capture** shows: dashboard, chart, SQL chart, explore,
data app, AI artifact or document. Code: `LightdashPage`.

**Minimal page**:
A content page without the app's navigation, made to be captured. Explore
**unfurls** capture the full page instead.

**Screenshot**:
The PNG a **capture** returns.

**Export**:
A person asks for content as a file. Image and PDF exports are **captures**;
CSV and spreadsheet exports are not.

**Unfurl**:
The preview Slack shows for a pasted app link: title, description and an
image. The image is a **capture**.
_Avoid_: unfurl for captures in general (`UnfurlService` performs them all)

**Scheduled delivery**:
Content sent on a schedule to email, Slack, Teams or Google Sheets. Image and
PDF formats normally use a **capture**. With the organization flag
`native-chart-image-deliveries`, the scheduler can draw a saved chart's PNG
directly from its query results. See [eligibility and rollout](../feature-flags.md#native-chart-image-deliveries).

**Send now**:
A **scheduled delivery** run once, immediately, from settings that are not
saved.

**Image notification**:
A **scheduled delivery** message that carries a **capture**.

### Signing in

**Login grant**:
A one-time token, valid for a minute, that opens one **capture session**.

**Capture session**:
The session one **capture attempt** uses: opened by a **login grant**, with a
fixed expiry that requests never extend, deleted when the attempt ends.
_Avoid_: headless session, render session

**Capture actor**:
Who a **capture** runs as: a person, or a service account.

**Embed capture**:
A **capture** of an embedded dashboard. It signs in with the embed token, so
it has no **login grant** or **capture session**; embed scopes already limit
it.

**Browser token**:
The secret the backend presents to connect to the **headless browser**. It
identifies the backend, not a person.
_Avoid_: login token, session token

### What a capture may do

**Operation access**:
Whether an operation reads or writes. Every route and permission check is
classified as one. A read may still record things, such as query history or
view counts. Code: `OperationAccess` (`auth/operationAccess`).
_Avoid_: scope (already means custom-role scopes, embed scopes and OAuth token
scopes)

**Access limit**:
A narrowing of an account's rights to read **operation access**, or to none.
An account without one has its full rights. A **capture session** has a read
limit; an OAuth token derives its limit from its scopes. Code: `AccessLimit`.

**Enforcement**:
Whether an **access limit** refuses operations it does not allow (enforce) or
only records them (log). Code: `Enforcement`.

**Access refusal**:
An operation an **access limit** did not allow, recorded under either
**enforcement**. Logged as `access_refusal`.
