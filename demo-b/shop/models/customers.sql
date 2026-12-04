{{ config(materialized='view', schema='jaffle', alias='customers') }}
select customer_id, age, created, number_of_orders, customer_lifetime_value from jaffle.customers
