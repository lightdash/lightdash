{% if target.type == 'snowflake' %}
SELECT * REPLACE (TO_TIMESTAMP(REPLACE(timestamp, ' UTC', '')) AS timestamp)
FROM {{ ref('raw_tracks') }}
{% elif target.type == 'fabric' %}
SELECT
    CAST(REPLACE(timestamp, ' UTC', '') AS DATETIME2(6)) AS timestamp,
    user_id,
    id,
    event,
    context_app_version,
    event_text,
    timestamp_EST
FROM {{ ref('raw_tracks') }}
{% else %}
SELECT * FROM {{ ref('raw_tracks') }}
{% endif %}
