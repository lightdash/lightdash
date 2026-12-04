{{ config(materialized='view', schema='jaffle', alias='customers') }}
select customer_id, created, number_of_orders, days_since_last_order from jaffle.customers
