{{ config(materialized='view', schema='jaffle', alias='customers') }}
select customer_id, first_name, age from jaffle.customers
