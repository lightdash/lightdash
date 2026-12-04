{{ config(materialized='view', schema='jaffle', alias='fanouts_accounts') }}
select account_id, industry, segment, estimated_annual_recurring_revenue from jaffle.fanouts_accounts
