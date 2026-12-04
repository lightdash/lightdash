# xt14 fixtures

Fixture dbt projects for preview checks of joins across sources. No product code.

- `base`: the first source of the test project (`base_orders`).
- `crm`: `customers` and `crm_accounts`. `crm_nocust`: the same without `customers`.
- `erp`: another model named `customers`.
- `shop`: `shop_orders` joins the bare name `customers`. `shop_v2`: the join goes to `crm_accounts`.
