{{ config(materialized='view', schema='jaffle', alias='stg_customers') }}
select * from jaffle.stg_customers
