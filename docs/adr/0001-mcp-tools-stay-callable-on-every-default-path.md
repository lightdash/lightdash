# MCP tools stay callable on every default path

Customers call MCP tools by name from content they keep: Claude artifacts,
saved prompts, scripts. The server teaches them to: the built-in
`mcp-artifact-integration` skill tells a model to call `run_metric_query` and
`run_sql` from HTML and React artifacts. So a tool's name, its input schema
and its result shape are a public contract on every path a customer is on by
default, including a runtime variant chosen by a feature flag that is on by
default. A newer tool is added beside the older ones, not in place of them.
Different models may pick different tools; that is accepted as long as every
tool stays listed and callable. Removing, renaming or narrowing a tool is a
breaking change that needs its own decision and notice to customers, never a
side effect of a rollout.

Breaking, on any default path:

- a tool is no longer listed or callable, or is renamed;
- an input is removed or renamed, becomes required, accepts fewer types or
  values, or changes meaning;
- a result field is removed or renamed, or changes type or meaning.

Not breaking: adding a tool; adding an optional input; accepting more values;
adding a result field; editing a description, the server instructions or a
skill, including to steer models to a newer tool; hiding a tool from a caller
who lacks the permission or OAuth scope for it; changing a variant behind a
flag that is off by default.

## Context

PR #33439 (first released in 3.422.0) stopped registering `run_metric_query`,
`run_sql` and `render_chart` on the composer query path, the runtime variant
behind the `compose-sql-runner` flag, which is on by default in production.
Saved artifacts that called `run_metric_query` stopped returning data. PR
#33679 listed the tools again.

No check caught it. `mcp-tools-1.0.json` is built from the tool definitions,
not from what each path registers, and runtime variants do not regenerate it,
so the release-safety MCP diff saw no change.

We could not see it either. A call to an unregistered tool is answered by the
MCP SDK's `tools/call` handler (`McpServer` in `@modelcontextprotocol/sdk`)
with a `Tool <name> not found` tool error, before it reaches
`wrapToolCallback` in `McpService.ts`. It writes no `mcp_tool_call` row and
no analytics event, and the router's request log (`routers/mcpRouter.ts`)
names the method and user, not the tool.

A fix also arrives late. Clients cache the tool list; the server advertises
`tools.listChanged: false` and builds a fresh stateless server per request,
so it cannot tell a client the list changed. Composer queries
[ADR 0010](../composer-queries/adr/0010-composer-rules-live-on-the-query-tool-and-a-pointed-to-skill.md)
measured a changed tool description reaching Claude chat users only in a new chat, after
a tool-list refresh, or up to 28 minutes later.

## Considered options

- Keep the old tools callable but unlisted: rejected. The SDK's one switch,
  `disable()`, both unlists a tool and refuses calls to it
  (`Tool <name> disabled`). Callable-but-unlisted needs a patch to the SDK's `tools/call`
  handler or a write to its private `_registeredTools`, carried across every
  SDK upgrade, to buy a shorter tool list.
- Remove the tools and ask customers to migrate: rejected. We cannot see who
  calls a removed tool, so we cannot tell whom to ask, and their content
  breaks on the release, before any notice is read.

Revisit when MCP clients surface a deprecation signal from the server, or
when calls to unknown tool names are recorded so a removal can be measured.
