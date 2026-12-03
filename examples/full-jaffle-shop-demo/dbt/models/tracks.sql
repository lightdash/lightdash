{% if target.type == 'snowflake' %}
SELECT * REPLACE (TO_TIMESTAMP(REPLACE(timestamp, ' UTC', '')) AS timestamp)
FROM {{ ref('raw_tracks') }}
{% else %}
SELECT * FROM {{ ref('raw_tracks') }}
{% endif %}
