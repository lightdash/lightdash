{% if target.type == 'bigquery' %}
    {{
        config(
            partition_by={
                "field": "event_timestamp",
                "data_type": "timestamp",
                "granularity": "day"
            }
        )
    }}
{% endif %}

{% if target.type == 'fabric' -%}
-- Fabric has no offset-aware timestamp; the seed loads the "+00" values as text.
select
    event_id,
    CAST(LEFT(event_timestamp, 19) AS DATETIME2(6)) AS event_timestamp,
    event_timestamp_ntz,
    CAST(LEFT(event_timestamp_raw_utc, 19) AS DATETIME2(6)) AS event_timestamp_raw_utc,
    category
from {{ ref('raw_timezone_test') }}
{%- else -%}
select
    event_id,
    event_timestamp,
    event_timestamp_ntz,
    event_timestamp_raw_utc,
    category
from {{ ref('raw_timezone_test') }}
{%- endif %}
