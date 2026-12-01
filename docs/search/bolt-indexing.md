# Project Bolt: indexing

## Problem

Bolt starts empty, so every space, chart, dashboard, explore and field needs an index row, and every later change has to reach it. That has to happen while content keeps changing, with jobs that can be killed at any point, on a scheduler shared by every organisation. Today's search avoids all of this, because Postgres computes its index from each row.

## Solution

One indexer turns an item into an index row, and two jobs call it. The backfill fills a whole project once, throttled and at low priority. The worker handles each change as it happens. They are separate so that a long backfill never holds up a fresh edit.

### Capturing changes

There are two places to catch a change, and we have not chosen between them. The rest of this document assumes triggers, because the backfill relies on their queue.

| | Application hooks | Database triggers |
|---|---|---|
| Coverage | About 90 model methods, plus every new write path | Every write to a content table |
| What it misses | Cascading deletes, raw SQL and scripts | Nothing written to a content table |
| When it fails | Silently | The change waits in a queue |
| Where the logic lives | TypeScript | The database, which is new for Lightdash |
| Delay | None | A short one |

### Backfill

Change capture is switched on first. The backfill then goes through a project one kind at a time: it lists the ids in order, fetches 1,000 at a time, writes their rows and saves the last id as its cursor. Every kind is paged by its UUID, which never changes. Explores are paged by name, because a recompile gives them new ids.

Changes made during the backfill are also in the queue, so the worker covers whatever the backfill cannot see.

| Event | Result |
|---|---|
| An item behind the cursor is edited or created | The worker indexes it |
| An item ahead of the cursor is edited | Both handle it, and the second write changes nothing |
| An item is deleted while the backfill holds it | The backfill writes a stray row, and the final sweep removes it |
| The backfill job is killed | The retry continues from the saved cursor |
| The worker is stopped | Changes wait, and the project is not ready until they are handled |

When every kind has been walked, the backfill removes rows whose source is gone and notes the highest queue number. The project is ready once the worker has handled every change up to that number.

## State

The backfill keeps one record per project: status, cursor, the queue number it finished at, and progress counts. A retry continues from it, and it drives the progress bar. Each index row also carries a hash of its content, which is how unchanged rows are skipped.

## Pace

The benchmark wrote about 20,000 rows a second. In production the backfill writes 1,000 rows a second, one batch each second. The pause between batches is the only setting, and a person changes it.

| Size | Rows | Time |
|---|---|---|
| 200 charts, 500 fields | 800 | ~1 second |
| 3.6k charts, 28k fields | 32,000 | ~30 seconds |
| 40k charts, 952k fields | 1,000,000 | ~17 minutes |
| 2.5M charts, 13M fields (the whole benchmark) | 16,000,000 | ~4.5 hours |

## Open issues

- The backfill can write an older copy of an item over a newer one. The two jobs should take turns on a project.
- Copying a project for a preview queues one change per row. A large batch should become one backfill of that project.
- After a compile, new fields are not searchable until the reindex finishes. That reindex should run unthrottled.
- A nightly full rerun costs about half of a first run. It could run weekly or skip previews.
