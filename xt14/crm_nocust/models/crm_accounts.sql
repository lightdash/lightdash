{{ config(materialized='view', schema='jaffle', alias='customers') }}
select customer_id, first_name as account_name from jaffle.customers
