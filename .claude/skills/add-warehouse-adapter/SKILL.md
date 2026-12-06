---
metadata:
  internal: true
---

# Add a Warehouse Adapter

Playbook for adding a warehouse connection. It covers the initial PR and the
follow-up work that earlier adapters needed after they merged.

Reference adapters, newest first:

| Adapter | Initial PR | Why read it |
|---------|-----------|-------------|
| Microsoft Fabric | branch `claude/warehouse-integration-playbook-sq8and` | First non-`LIMIT` dialect (Transact-SQL). Read for the dialect seam. |
| DuckDB / MotherDuck | #21558 | Most recent merged adapter. Embedded driver, several connection types. |
| Athena | #19751, #19752 | Cloud warehouse with several auth modes. |

## How to work

1. Add the enum values in `packages/common` first (`WarehouseTypes`,
   `SupportedDbtAdapter`). Almost every touchpoint is an exhaustive `switch`
   or `Record` over one of them.
2. Run `pnpm -F common typecheck`, then build common and typecheck each
   package. Fix the errors the compiler lists. This finds most touchpoints.
3. The compiler does not find the rest. Work through "What the compiler
   misses" before you call the adapter done.
4. Ship behind a feature flag until a live instance passes the checks in
   "Validate on a live instance".

Build order matters, because packages import each other's build output:

```bash
pnpm -F common build && pnpm -F @lightdash/warehouses build
NODE_OPTIONS="--max-old-space-size=8192" pnpm -F backend typecheck
```

## Decide before you write code

- **Type name.** Use the dbt adapter's `type` value (`fabric`, `duckdb`). The
  CLI and backend match dbt profiles on it.
- **Driver.** Prefer a pure-JavaScript driver. A native driver needs Docker
  and Nix changes and breaks installs on some platforms.
- **Auth modes in scope.** Ship one. List the others as follow-ups. Athena
  and DuckDB each added auth modes in later PRs (#20204, #24839, #22595).
- **SQL dialect distance.** Check the list in "SQL dialect". If the
  warehouse lacks `LIMIT`, `GROUP BY 1` or `NULLS FIRST/LAST`, plan for
  query-builder work, not only adapter plumbing.
- **Personal credentials and AI service account.** Decide whether users can
  bring their own credentials, and whether the AI agent identity is
  supported or marked-only.

## Layer 1: Common (`packages/common`)

Types, in `src/types/projects.ts`:

- [ ] `WarehouseTypes` entry
- [ ] `CreateXxxCredentials` with a `type` discriminant
- [ ] `XxxCredentials = Omit<CreateXxxCredentials, SensitiveCredentialsFieldNames>`
- [ ] New secret field names in `sensitiveCredentialsFieldNames`
- [ ] The three unions: `CreateWarehouseCredentials`, the
      optional-secrets variant, and `WarehouseCredentials`
- [ ] `fillOmittedSecrets` case
- [ ] `startOfWeek`, `dataTimezone`, `timeoutSeconds` and
      `requireUserCredentials` on the credentials type if the warehouse
      supports them. DuckDB missed `dataTimezone` (#21587).
- [ ] Explicit named exports in `src/index.ts`. This file does not use
      `export *` for `projects.ts`.

Other common files:

- [ ] `src/types/dbt.ts`: `SupportedDbtAdapter` entry, `normaliseModelDatabase`
- [ ] `src/types/userWarehouseCredentials.ts` and
      `src/types/personalWarehouseCredentials.ts`
- [ ] `src/types/agentIdentity.ts`, `sharedSignIn.ts`,
      `warehouseConnections.ts`, `dataTimezonePreview.ts`, `mergeQuery.ts`
- [ ] `src/utils/warehouse.ts`: quote character, connection defaults,
      any-value aggregate
- [ ] `src/utils/warehouseLocation.ts`, `virtualView.ts`
- [ ] `src/utils/sqlDialect.ts`: `sql-formatter` language (#21756)
- [ ] `src/utils/timeFrames.ts`: truncation, extraction, start of week,
      time zone conversion
- [ ] `src/compiler/translator.ts`: `convertTimezone`
- [ ] `src/compiler/filtersCompiler.ts`: date and timestamp literals,
      boolean filters, period-to-date filters
- [ ] Tests for time frames and filters in the new dialect

## Layer 2: Warehouse client (`packages/warehouses`)

- [ ] `src/warehouseClients/XxxWarehouseClient.ts`
  - `XxxSqlBuilder extends WarehouseBaseSqlBuilder`
  - `XxxWarehouseClient extends WarehouseBaseClient<CreateXxxCredentials>`
  - Implement `streamQuery`, `getCatalog`, `getAllTables`, `getFields`.
    The base class provides `test`, `runQuery` and `executeAsyncQuery`.
  - Pass credentials to the driver directly. Never use `process.env`.
- [ ] Register in `src/warehouseClientFromCredentials.ts`,
      `src/warehouseSqlBuilderFromType.ts`, `src/ssh/sshTunnel.ts` and
      `src/index.ts`
- [ ] Unit tests with the driver mocked

Client checks that earlier adapters fixed after merge:

- [ ] **Type mapping** covers every warehouse type, including nullable and
      parameterised forms. Athena missed `FLOAT` (#23749).
- [ ] **`numericKind`** is set on numeric fields (#28750).
- [ ] **Timestamp domain** is reported for naive and aware timestamp types.
- [ ] **Catalog scope.** `getCatalog` and `getAllTables` read the databases
      and schemas the project uses, not one hardcoded schema (#30492).
- [ ] **Errors** map to `WarehouseConnectionError` and `WarehouseQueryError`
      with a line number where the driver gives one (#22739).
- [ ] **Backpressure and cancel.** Streaming pauses the driver while the
      consumer is busy and cancels the query if the consumer fails.
- [ ] **Query tags** reach the warehouse.
- [ ] **String escaping** follows the warehouse's rules. Test quotes,
      backslashes and comment markers (#24919 to #24937).
- [ ] **Start of week** reaches the SQL builder (#21565).

## Layer 3: SQL dialect

The query builders assume a Postgres-like dialect. What each warehouse
supports is declared once, in `SQL_DIALECTS` in
`packages/common/src/utils/warehouseDialect.ts`. The record is exhaustive
over `SupportedDbtAdapter`, so a new adapter does not compile until it
declares each entry. Check every entry against the warehouse docs.

| Entry | Standard value | Rendered by |
|-------|----------------|-------------|
| `rowLimit` | `LIMIT n OFFSET m` | `getLimitSql` |
| `groupBy` | `GROUP BY 1,2` | `getGroupBySql` |
| `nullOrdering` | `NULLS FIRST` / `NULLS LAST` | `getOrderBySql` |
| `booleanLiterals` | `true` / `false` | `getBooleanLiteralSql` |
| `noOpPredicate` | `true` | filter renderers |

Rules for the builders:

- Never write these clauses inline. Call the render function.
- Pass expressions, not rendered `expr AS alias` strings. Keep the
  expression next to the select when you build it (see `selectExprs`).
- For a new dialect difference, add an entry to `SqlDialect` and a render
  function. Do not branch on the adapter in a builder.

Also check: `ORDER BY` inside a CTE or subquery, percentile and median
syntax, interval arithmetic, array functions, null-safe equality, string
concatenation, and default collation case sensitivity.

Files that write these clauses directly:

- `packages/backend/src/utils/QueryBuilder/MetricQueryBuilder.ts`
- `packages/backend/src/utils/QueryBuilder/PivotQueryBuilder.ts`
- `packages/backend/src/utils/QueryBuilder/SqlQueryBuilder.ts`
- `packages/backend/src/utils/QueryBuilder/utils.ts` (`applyLimitToSqlQuery`)
- Pre-aggregate and funnel services

`MergeQueryBuilder.ts` and `ee/services/ai/utils/getPivotedResults.ts` also
write these clauses, but their SQL runs on DuckDB, not on the warehouse.

The snapshot suites under
`packages/backend/src/utils/QueryBuilder/metricQueryBuilderSnapshots/` run
once per `SupportedDbtAdapter`. A new adapter writes new snapshots on the
first run. Read them. They show the SQL the adapter produces.

Formula dialect (`packages/formula`) is separate. Athena added it later
(#22392). Add it in the first PR, or hide formulas for the adapter.
A dialect is one record in `src/codegen/dialects.ts`; adding its name to
`Dialect` and `SUPPORTED_DIALECTS` turns the formula UI on for it. An
engine with no boolean type sets `booleans` so the generator converts
between predicates and values (see `FABRIC_CONFIG`).

Timezones: fill in `dateTruncTimezoneConversions` and
`dateExtractsTimezoneConversions` in `src/utils/timeFrames.ts`. An engine
that does not take IANA zone names needs a name map; Transact-SQL uses
`getWindowsTimeZone` (`src/utils/windowsTimeZones.ts`, from CLDR
`windowsZones`).

## Layer 4: Backend (`packages/backend`)

- [ ] Migration that inserts the type into `warehouse_types`:
      `pnpm -F backend create-migration add_xxx_warehouse_type`
- [ ] `src/database/entities/warehouseCredentials.ts`
- [ ] `src/dbt/targets/xxx.ts`, registered in `src/dbt/targets/index.ts`.
      Pass secrets with `envVarReference()` and `envVar()`.
- [ ] `src/dbt/DbtMetadataApiClient.ts` quote characters
- [ ] `ProjectService`, `UserWarehouseCredentialsModel` and
      `WarehouseClientFactory` switches
- [ ] AI service account and agent marker switches under
      `src/services/AiAccessService`, `AiServiceAccountService` and
      `WarehouseClientFactory`
- [ ] Mocks: `src/dbt/targets/targets.mock.ts`, `legacyProfiles.mock.ts`
- [ ] Do not commit `src/generated/*`. CI regenerates it.

## Layer 5: Frontend (`packages/frontend`)

- [ ] `components/ProjectConnection/WarehouseForms/XxxForm.tsx`, exporting
      `XxxSchemaInput`
- [ ] Logo in `ProjectConnectFlow/Assets/`. Use the vendor's official asset.
- [ ] `WarehouseForms/defaultValues.ts` and `validators.ts`
- [ ] `WarehouseSettingsForm.tsx`, `DbtSettingsForm.tsx`,
      `ProjectConnectFlow/utils.tsx`
- [ ] `UserSettings/MyWarehouseConnectionsPanel/`: `CreateCredentialsModal`,
      `EditCredentialsModal`, `WarehouseFormInputs`
- [ ] Hide settings the warehouse does not support. Data time zone showed
      for BigQuery and Athena until #21741.
- [ ] Gate the warehouse in the picker behind the feature flag.

## Layer 6: CLI (`packages/cli`)

- [ ] `src/dbt/targets/xxx.ts` with an ajv schema and a converter
- [ ] `src/dbt/profile.ts` case
- [ ] `src/handlers/dbt/getWarehouseClient.ts` mock credentials
- [ ] Tests for every profile shape the dbt adapter accepts. DuckDB missed
      a token in the path query string (#22778).

## Layer 7: Docker, Nix, demo project

- [ ] `Dockerfile`: add `dbt-xxx` to the dbt venvs that support it. Add the
      system packages its driver needs.
- [ ] `DBT_VERSION_SUPPORTED_WAREHOUSES` in
      `packages/common/src/types/projects.ts` matches the venvs in the
      `dockerfile`. Leave out dbt versions whose adapter needs a system
      library the image does not ship (dbt-fabric before 1.11 needs ODBC).
- [ ] `flake.nix` if the adapter needs system libraries
- [ ] Do not edit `examples/full-jaffle-shop-demo/profiles/profiles.yml`.
      The pre-commit hook rejects it. Pass a profile from outside the repo.
- [ ] `examples/full-jaffle-shop-demo`: seed column types and warehouse
      branches in `dbt/macros/` and models (#20634)
- [ ] `dbt seed --target xxx && dbt run --target xxx` on a live instance

## What the compiler misses

- String arrays of warehouse names: `warehouseTypes` in the entity file,
  frontend label lists, docs.
- Regexes over quote and comment characters in
  `QueryBuilder/utils.ts`.
- Test mocks cast with `as unknown as WarehouseSqlBuilder`. A new
  interface method does not fail them. Prefer pure functions keyed by
  adapter type over new interface methods.
- Raw SQL strings in the query builders (see Layer 3).
- Generated artefacts: `pnpm generate-api`,
  `pnpm generate:chart-as-code-schema`, `pnpm check:chart-as-code-schema`.

## Validate on a live instance

Unit tests check the SQL text. Only a live warehouse checks that it runs.

- [ ] Connection test passes and fails with a readable message
- [ ] `dbt seed` and `dbt run` on the demo project
- [ ] `lightdash deploy` with the CLI target
- [ ] Explore: dimensions and metrics, each time grain, custom start of
      week, sorts with nulls, row limit, totals
- [ ] Filters: string, number, boolean, date, timestamp, period to date
- [ ] Table calculations, custom dimensions, bins, pivots
- [ ] SQL runner: limit, user `ORDER BY`, CTEs, a failing query
- [ ] Dashboards with a date zoom and a project time zone other than UTC
- [ ] Catalog and table list with more than one schema
- [ ] `packages/api-tests` pivot suite with the adapter added (#24688)

## Follow-ups to plan for

Each of these was a separate PR on an earlier adapter. Plan them now or
write an issue for each.

| Area | Earlier fix |
|------|-------------|
| Start of week not applied | #21565 |
| Data time zone missing or shown in the wrong place | #21587, #21741 |
| SQL formatter dialect | #21756 |
| More auth modes | #20204, #20315, #22595, #24839 |
| More connection types | #23446 |
| CLI profile variants | #22778 |
| Type mapping gaps | #23749 |
| Classified errors | #22739 |
| Catalog scope | #30492 |
| Formula dialect | #22392 |
| SQL escaping and hardening | #24919, #24924, #24925, #24937 |
| Demo project compatibility | #20634 |

## Rollout

1. Merge behind a feature flag. Hide the warehouse in the picker.
2. Turn the flag on for an internal organization. Run the live checks.
3. Write the docs page and the changelog entry.
4. Turn the flag on for everyone, then remove it.
