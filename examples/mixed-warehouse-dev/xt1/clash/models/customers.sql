{{ config(materialized='view', schema='jaffle', alias='customers') }}
select customer_id, first_name, last_name from jaffle.customers
