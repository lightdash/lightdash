{{ config(materialized='view', schema='jaffle', alias='accounts_raw') }}
select account_id, industry, segment from jaffle.accounts_raw
