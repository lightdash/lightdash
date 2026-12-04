{{ config(materialized='view', schema='jaffle', alias='plan') }}
select id, plan_name from jaffle.plan
