# xt10 fixtures

Two small dbt projects for exploratory tests of several dbt projects linked with dbt-loom.

- `loom_a`: upstream project. `a_customers` and `a_orders` are public, `a_internal` is protected.
- `loom_b`: downstream project. `b_order_facts` uses `ref('loom_a', 'a_orders')` through dbt-loom and has a Lightdash join to `a_customers`.

Each project has a `lightdash.config.yml` with one parameter of its own.
