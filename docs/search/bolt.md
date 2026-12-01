# Project Bolt: Search 2.0

## Problem

Lightdash search is used in three places: the omnibar, the in-app agent, and the MCP tools. People use it to reach content they already know about. Agents use it to learn what exists before they build something, so what search misses, an agent never sees. All three share one pipeline, and it falls short on relevance and on speed.

### Relevance

Search matches only names and descriptions, so it can't find a chart by the fields it uses or a SQL chart by the table it queries. Asked for a revenue chart, an agent can't see that one already exists, so it builds another. What does match is ordered by text alone, separately for each content type, and cut to the top 10 of each. Views, recency and verification play no part, so the chart everyone uses can sit below an abandoned copy with a similar name.

### Speed

Search takes longer as a project grows.

| Project | p50 | p99 |
|---|---|---|
| 200 charts, 500 fields | 115 ms | 270 ms |
| 3.6k charts, 28k fields | 165 ms | 322 ms |
| 12k charts, 236k fields | 495 ms | 986 ms |
| 40k charts, 952k fields | 1,591 ms | 2,542 ms |
| 12k charts, 236k fields, 10 concurrent searches | 2,364 ms | 3,129 ms |

The wait has two causes. On small projects it is a fixed cost: each content table has one text index shared by every project, so Postgres reads matches from every project and discards almost all of them. On large projects it is the explores, which are loaded and matched in Node on every search.

## Solution

Bolt is one table, `bolts`, with a row for every space, dashboard, chart, SQL chart, data app, document, explore and field. Every search is a single query on that table.

### Relevance

Each row has a title, a description and a body. The body holds text that today's search doesn't index: field names, SQL, tab names. Bolt matches on all of it and scores every result on one scale, using how content is used.

| | Search | Bolt |
|---|---|---|
| Find a chart by a field it uses | ❌ Not found | ✅ Found |
| Find all content that uses a field | ❌ Not possible | ✅ One call |
| Find a duplicate of a chart about to be built | ❌ Not possible | ✅ Exact match |
| Find a SQL chart by a table it queries | ❌ Not found | ✅ Found |
| Find a dashboard by a tab name | ⚠️ Separate result type | ✅ Same ranked list |
| Rank by views and recency | ❌ Text match only | ✅ Part of the score |
| Rank verified content higher | ⚠️ Separate query | ✅ Part of the score |
| Rank your recently viewed content higher | ❌ | ⚠️ Designed, not in the prototype |
| One ranked list | ⚠️ Top 10 per type | ✅ Top 50 overall |
| Hidden results are replaced | ❌ | ✅ |

Each result also says why it matched, so an agent can skip weak candidates without opening them. Whether Bolt's ordering is better is not yet measured, and the plan is to tune it against real click data.

### Speed

A Bolt search filters on its project directly, applies permissions in the same query, and never loads explores into Node, because explores and fields are rows like everything else.

| Project | Search | Bolt | Faster |
|---|---|---|---|
| 200 charts, 500 fields | 115 ms | 5 ms | 23× |
| 3.6k charts, 28k fields | 165 ms | 25 ms | 7× |
| 12k charts, 236k fields | 495 ms | 35 ms | 14× |
| 40k charts, 952k fields | 1,591 ms | 59 ms | 27× |
| 12k charts, 236k fields, 10 concurrent searches | 2,364 ms | 296 ms | 8× |

Measured on 13 million fields and 2.5 million charts across 3,937 projects. The gap held under heavy database load. There is one caveat: a one-line fix to Search, filtering charts by their own project, would remove much of the wait on small projects. Large projects, field search, and finding content by what is inside it need Bolt.

## Freshness

Today's search can't go stale, because Postgres computes its index from each row. Bolt holds text from other tables, so every change must reach it. There are two ways to catch changes: the application calls the indexer wherever it saves content, or a database trigger on each content table queues the change for a background job. Application code is familiar but cannot cover every write. Triggers cover everything but put logic in the database. The choice is open.

## Backfill

Backfill is a hard engineering problem. Millions of existing rows have to be indexed while people keep editing content, and the job can be killed at any point. It walks one project at a time and skips rows that have not changed, so it is safe to stop, resume and rerun. At about 1,000 rows a second, a typical project takes a second or two and the benchmark's 16 million rows take about 4.5 hours. Each project shows a progress bar until it is ready.

## Rollout

Bolt ships dark, then one flag switches it on organisation by organisation, for the omnibar, the agent and the MCP tools together. Only projects marked ready are served by Bolt, and Search stays as the fallback until the end.

| Step | What happens |
|---|---|
| 1. Build | Ship the table, change capture and worker. Backfill runs. Nobody reads from Bolt. |
| 2. Shadow | Run Bolt next to Search on real queries. Log latency by project size and how the results differ. |
| 3. Enable | Turn the flag on for our own organisation, then for a growing share of organisations. |
| 4. Retire | Remove the old search queries once the flag is on everywhere. |

## Security

Bolt puts every organisation's content in one table, so we should be careful.

- Every query filters on organisation and project. The organisation always comes from the signed-in user.
- An item's space and trash state are read live, so a stale row can't expose it.
- A re-check of 1,200 viewer searches against today's permission code found no leaks.

## Embeddings

Bolt is keyword search. It matches words and their stems, so "orders" finds "order", but "sales" does not find a chart called "Revenue by region". Search by meaning needs embeddings, which neither Bolt nor today's search uses.

| | Keyword search | Embeddings |
|---|---|---|
| Matches on | The same words | Similar meaning |
| Made by | Postgres, from the text | An embedding model, outside the database |
| Good at | Names, field ids, SQL | Questions phrased differently from the content |
| Cost | None beyond the index | A model call for every item created or changed |
| Self-hosted | Works with Postgres alone | Needs a model provider |

## Future

Bolt also prepares us for other search tools. Every surface calls one service, so a different engine can go behind it later without changing the omnibar, the agent or the MCP tools. Postgres is enough at our size. Far larger projects could outgrow it, and the candidates then are turbopuffer and Elastic. Either would be optional, because self-hosted Lightdash has to work on Postgres alone.
