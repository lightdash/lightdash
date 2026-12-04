{{ config(materialized='view', schema='jaffle', alias='combined_fields_customers') }}
select customer_id, first_name as account_name from jaffle.combined_fields_customers
