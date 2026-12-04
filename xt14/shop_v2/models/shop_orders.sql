{{ config(materialized='view', schema='jaffle', alias='orders') }}
select order_id, customer_id, status from jaffle.orders
