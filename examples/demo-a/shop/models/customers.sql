{{ config(materialized='view', schema='jaffle', alias='customers') }}
select customer_id, first_name, age, created, number_of_orders, customer_lifetime_value from jaffle.customers
