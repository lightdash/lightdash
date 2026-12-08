# Automatic analytics content updates

Nightly compaction starts at 00:30 UTC. After compaction, the scheduler queues
analytics content reconciliation as a separate background job. It uses the existing managed-organization iterator,
restricted to organizations with an analytics project, to enqueue one sync job per
organization, then calls the existing analytics status and sync methods.
Organization admins can trigger recovery with `POST /api/v1/org/analytics-project/sample-content`.

The existing scheduler includes `reconcileAnalyticsContent` and `syncAnalyticsContent`
by default; no extra worker deployment is required. Deployments with an explicit
`SCHEDULER_INCLUDE_TASKS` allowlist must include these tasks. They can be disabled
with `SCHEDULER_EXCLUDE_TASKS`, or assigned to a separate worker using the existing
include/exclude configuration.

Sync jobs use low priority, per-organization deduplication and a shared queue that
serializes installations. Each nightly sync job starts at an offset of up to two hours
after reconciliation. The offset is derived from the organization UUID, so it is the
same every night, and instances that share a database do not install content at the
same moment. Syncs queued for a single organization start immediately. Compaction only enqueues reconciliation and releases its
own queue; it does not wait for content installation. These jobs share scheduler
capacity and occupy a worker slot while running.

The worker uses a current active organization administrator and the existing
permission checks; content versions are attributed to that administrator.
An organization without an eligible admin cannot sync automatically. Each job
retries independently, without rerunning compaction or blocking other organizations.

One hash in the existing content-as-code snapshots records successful installation
of models, charts and dashboards. The same snapshot keeps the hash of each chart and
dashboard as last uploaded. Sync also publishes a default homepage when
one is absent and provisions an Analytics agent for eligible projects that lack one.
When the bundle is current, sync does nothing. When it is not, sync refreshes the
models and uploads only the charts and dashboards whose shipped definition changed,
that were deleted, or whose dashboard lost its verification. A dashboard is uploaded
again when any of its charts is. Failed installation leaves the previous marker so
retries can use the existing installer.
There is no new table, migration, user type or credential. Edits to a managed chart
or dashboard are replaced when a release changes that chart or dashboard; custom
copies and existing access are preserved.

When data apps are enabled, sync also installs the Adoption data app in the
managed Analytics space. A shipped source change queues a new version in the
standard data app build pipeline. Find the app in the managed Analytics space.
It shows adoption across the organization by team and feature using rolling windows.

Content sync can also install chart types from the chart library into the
Analytics project, for managed charts that use one. It reads the library at
`LIGHTDASH_CHART_REGISTRY_URL`, which defaults to the official chart library;
set it to an empty string to turn installs off. Installs run only when content
is uploaded: when the Analytics project is created, and by the scheduled sync
when the project's content is out of date, for example after a Lightdash upgrade
changes the bundled content. They are attributed to the organization admin who
uploads the content and need no user action. A chart type that
cannot be installed, or that does not fit the chart, leaves that chart in its
plain form, and sync still completes. Failed installs are not retried until the
next content upload. To upload content on demand, call
`POST /api/v1/org/analytics-project/sample-content`. An installed
chart type is upgraded only when it is below the version a managed chart needs;
unpinned charts in the Analytics project that use that type move with it, and
pinned charts stay on their version. A chart type deleted from the Analytics
project is installed again on the next content upload.

Content sync updates definitions. Data freshness still depends on successful
compaction and metadata refresh; it is not a data backfill.
