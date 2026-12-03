{{ config(materialized='view', schema='jaffle', alias='orders') }}
select * from jaffle.orders
