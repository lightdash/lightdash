# Context Map

Glossaries of domain terms live per feature area. When code, docs, UI copy, or
agent output need a word for a domain concept, use the canonical term from the
relevant glossary — not the alternatives listed under _Avoid_.

Terms are unqualified within their own context. Outside it, qualify with the
context name (e.g. "pre-aggregate analytics", "pre-aggregate audit") to avoid
collisions with other contexts' or repo-wide meanings.

## Contexts

- [Data apps](./docs/data-apps/CONTEXT.md) — AI-generated interactive apps built on the semantic layer by a coding agent in a sandbox, versioned per prompt, found and read by the AI agent
- [Chart type registry](./docs/chart-types/CONTEXT.md) — official custom chart types published as prebuilt artifacts in a public registry and installed read-only per project, with explicit fork for customization
- [Pre-aggregates](./docs/pre-aggregates/CONTEXT.md) — user-defined, pre-computed summaries of explores that serve matching queries from materialized files instead of the warehouse
- [AI agent](./docs/ai-agent/CONTEXT.md) — the in-app conversational agent (Ask AI), what users pin to its prompts, and where it opens from
- [Agent identity](./docs/agent-identity/CONTEXT.md) — who agents run as on each warehouse, what they may do, and the words every agent screen uses for both
- [External sources](./docs/external-sources/CONTEXT.md) — uploaded CSVs and connected Google Sheets ingested to typed parquet and queried as explores on the DuckDB engine
- [Merge queries](./docs/merge-queries/CONTEXT.md) — joining the results of two or more explore queries on a shared key, executed as a composed query with the join running in DuckDB
- [Composer queries](./docs/composer-queries/CONTEXT.md) — shown to users as fusion queries: agent-authored pipelines of queries across sources, joined or transformed in DuckDB, shown as a chart artifact with the pipeline beside the result
- [Notifications](./docs/notifications/CONTEXT.md) — telling people something happened in the product on the channels they agreed to: events, recipients, channels, preferences and digests
- [Capture](./docs/capture/CONTEXT.md) — the headless browser loading app pages as someone to produce images and PDFs for exports, unfurls and scheduled deliveries; how a capture signs in and what it may do
