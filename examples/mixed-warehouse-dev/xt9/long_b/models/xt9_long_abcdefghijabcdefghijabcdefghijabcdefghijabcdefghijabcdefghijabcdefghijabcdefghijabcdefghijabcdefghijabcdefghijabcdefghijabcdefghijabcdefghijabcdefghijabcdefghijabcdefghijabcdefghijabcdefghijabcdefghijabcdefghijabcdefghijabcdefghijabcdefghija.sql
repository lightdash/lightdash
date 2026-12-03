{{ config(materialized='view', schema='jaffle', alias='customers') }}
select * from jaffle.customers
