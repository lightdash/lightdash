# Demo B fixtures

Small fixture projects for recorded demos on a preview environment. They read the seed tables in the `jaffle` schema.

- `shop`, `shop_ci`, `shop_today`: dbt project `shop` with `orders` and `customers`.
- `crm`, `crm_ci`, `crm_today`: dbt project `crm` with `accounts`.
- `events`: dbt project `events` with `app_events`, deployed with the Lightdash CLI.
- `finance`: a Lightdash YAML project with `payments`.

The `_ci` and `_today` copies are broken and repaired on purpose by later commits.
