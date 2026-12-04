Fixture dbt projects for a recorded demo of a Lightdash project with three sources.
They read tables of the seeded Postgres warehouse in schema `jaffle`.
- shop: orders, customers, payments
- crm: accounts, and a model named customers too
- finance: invoices (joins orders of shop) and customer_revenue (joins the bare name customers)
