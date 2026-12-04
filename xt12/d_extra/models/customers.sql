{{ config(materialized='view', schema='jaffle', alias='customers') }}
select customer_id, first_name, age, customer_lifetime_value from jaffle.customers
