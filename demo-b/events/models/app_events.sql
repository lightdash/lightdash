{{ config(materialized='view', schema='jaffle', alias='events') }}
select event_id, date, event from jaffle.events
