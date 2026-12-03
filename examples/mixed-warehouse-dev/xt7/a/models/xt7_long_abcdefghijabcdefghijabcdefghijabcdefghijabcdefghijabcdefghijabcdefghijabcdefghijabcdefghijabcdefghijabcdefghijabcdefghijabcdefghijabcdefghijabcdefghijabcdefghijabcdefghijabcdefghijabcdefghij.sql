{{ config(materialized='view', schema='jaffle', alias='combined_fields_customers') }}
select * from jaffle.combined_fields_customers
