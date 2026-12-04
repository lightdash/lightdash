{{ config(materialized='view', schema='jaffle', alias='events') }}
select event_id, event, date from jaffle.events
