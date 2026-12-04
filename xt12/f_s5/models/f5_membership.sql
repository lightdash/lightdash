{{ config(materialized='view', schema='jaffle', alias='membership') }}
select id, customer_id, plan_id from jaffle.membership
