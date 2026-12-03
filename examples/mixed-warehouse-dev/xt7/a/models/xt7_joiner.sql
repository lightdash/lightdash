{{ config(materialized='view', schema='jaffle', alias='stg_orders') }}
select * from jaffle.stg_orders
