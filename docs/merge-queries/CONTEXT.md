# Merge queries

Joining the results of multiple explore queries into one result set, in the
Explorer, over the semantic layer. All sources run as ordinary metric queries;
the join runs in DuckDB over their materialized results.

Read `architecture.md` in this directory before changing execution. A second,
older execution path still exists and is being removed; building against it is
the most common mistake in this area.

## Language

**Merge**:
Joining two or more explore queries on a shared key so their metrics appear side by
side in one result set. A property of a query, not a saved entity of its own.
_Avoid_: blend, union (a merge is a join, never a union), federated query

**Source**:
One side of a merge: an explore plus the metric query run against it. A merge
has at least two sources. The editor uses stable internal handles (`a`, `b`,
`source_2`, …); saved queries use readable source names.
_Avoid_: query (ambiguous with the merged query itself), side, input

**Leg**:
The executed result of one source: a real query with its own `query_history`
row, result file and cache entry. "Source" is the definition, "leg" is the run.
_Avoid_: sub-query, branch, child query

**Join key**:
The field, or fields, whose values are matched across sources. Each part names
one field per source, which may be differently named on each side. A key may
be any dimension of the source's explore, selected or not: the leg groups by
it, and the merged result shows it once, as the key column.
_Avoid_: merge key, join column, linking field

**Join-key filter**:
A dashboard filter on a join key. It applies to every source through the
field that source joins on, so a key the sources name differently still
needs only one dashboard filter.
_Avoid_: shared filter, unified filter, cross-source filter

**Join type**:
Which rows survive the join: `full` keeps rows any source has, `left` keeps
the first source's rows, `inner` keeps only keys found in every source. Surfaced to users as
what to include, never as SQL keywords.
_Avoid_: join mode, include mode (in code), outer join

**Merged result**:
The output of a merge: join key columns, then each source's value columns, then
any merge-level table calculations. Column names are output field ids, not the
internal positional aliases the builder uses.
_Avoid_: combined result, joined table, output set

**Merge table calculation**:
A calculation evaluated on the merged row, so it can reference fields from every
source. Distinct from a source's own table calculations, which are evaluated
before the join.
_Avoid_: post-join calculation, combined calculation

**Merged sort**:
The ordering of the merged result, by merged field id, applied once on the
merged statement. A leg never sorts: a sorted leg under the row cap would
contribute only its top rows and the join would look complete. The Explorer's
sort state belongs to the primary query, so a sort it set before the merge is
mapped to that field's merged column. A sort naming a field the merged result
does not carry is dropped, not refused, as a single query drops it.
_Avoid_: leg sort, source order

**Fan-out**:
The failure mode where a source carries a dimension that is neither joined on
nor pivoted, so its rows multiply across the join and its metrics are counted
more than once. Detected before execution and refused.
_Avoid_: row explosion, duplication, cartesian

**Repeat values**:
A per-source opt-in that turns the fan-out refusal into the lookup the user
asked for: the source's value columns repeat on every row the finer-grained source
produces for the same key. At most one source may keep unjoined dimensions;
every other source must opt into repetition. The finer-grained source keeps dimensions that are
not join keys. Off by default. A repeated column has no total over the merged
rows, because a sum would count it once per repeat.
_Avoid_: one-to-many join (in copy), broadcast, lookup join

**Refusal**:
A structured, pre-execution rejection of a merge that would produce wrong
numbers. Carries a kind, the source at fault and the field ids involved, so the
interface can name them in the user's own vocabulary. A refusal is not an
error: it is the feature working.
_Avoid_: validation error, failure

**Row cap**:
The maximum rows one source may contribute. A leg that reaches it is refused
before the join, naming the source, never silently trimmed, because a join over
a trimmed side returns numbers that look complete and are not. It is known only
once the leg has run, so unlike other refusals it arrives as the merged query's
error.
A result source is never re-run, so the row cap never bounded it: the only
bound that matters for it is the limit its own query ran with. A referenced
result that returned as many rows as that limit is refused at compile time,
naming the source, with re-running that query (higher limit or none) as the
remedy rather than a filter. Both checks refuse on evidence only: an
unrecorded limit or row count never refuses.
_Avoid_: limit (collides with the merged result's own limit), truncation

**Compose engine**:
The DuckDB instance that executes joins over materialized results. Shared with
the compose SQL runner and external sources. Not a warehouse, and not
per-project.
_Avoid_: merge engine (there is no engine specific to merges), DuckDB (as a
product noun in user-facing copy)

**Query source**:
A registered kind of node in a composed query: the semantic layer, raw SQL,
DuckDB over other results, or an external source. A merge is one semantic-layer node per source
and one DuckDB join node. See `docs/composer-queries/CONTEXT.md`.
_Avoid_: connector, provider, data source (collides with warehouse connections)

**Saved merge definition**:
What a chart version stores when its query is merged: the other queries by
the name they go by, the join, the keys, and the sort and limit of the merged
result. The chart's own query is the first input, by its explore's name.
Schema version 3 of `saved_queries_version_merges`, the chart API's
`merge` field, and chart-as-code's `merge:` block, all the same shape.
_Avoid_: pipeline (suggests ordered operations), DAG (the runtime query graph),
node (there are none in the saved definition)

## Boundaries

- Merges join the **semantic layer**. Merging existing query results by uuid is
  reachable through the AI agent path only. A merge saved with an external source
  leg still runs, but the Explorer no longer offers external sources when
  building a merge.
- The Explorer is the surface. The composed-query API is a separate developer
  surface with its own flag; a merge must not require it.
- Merges are not flagged; the Explorer marks the entry point as beta.
  Composition is not flagged either: it is the plumbing under merges and
  external sources both.

## Dashboards

A merged chart is an ordinary `saved_chart` tile. A tile's dashboard filters
are pushed into every source that has the field before the join (dimension
filters as WHERE, metric filters as HAVING). A join-key filter also reaches
every other source through the field that source joins on (its base date or
another interval of it, for a date key), so the join stays aligned; a filter no source has is dropped as it is
for any tile, except one that names a merged output column, which is refused
because the merge has no post-join filter stage. The tile echo attributes the
applied filters per source. The chart's own sort rides on the merge as its
merged sort. Dashboard sort overrides and date zoom are left unapplied on
merged tiles: the override has no merge-level input yet, and a grain cannot
be applied to one side only without misaligning the join.

A merged chart, on a tile or its own page, runs trusted like a plain chart:
the server loads the saved merge definition and skips the view-Explore and
custom SQL checks on each leg, so any viewer of the chart can run custom SQL
in any source. Saving checks each new or changed source instead, against that
source's explore.

## Related

- `architecture.md` in this directory: how a merge executes.
- `docs/composer-queries/CONTEXT.md`: the composed-query pipeline a merge executes as.
- `docs/external-sources/CONTEXT.md`: the other consumer of the compose engine.
- `docs/pre-aggregates/CONTEXT.md`: shares the DuckDB engine, different purpose.
