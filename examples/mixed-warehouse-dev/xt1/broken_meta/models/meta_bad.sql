{{ config(materialized='view', schema='jaffle', alias='stg_orders') }}
select order_id, customer_id, status from jaffle.stg_orders
