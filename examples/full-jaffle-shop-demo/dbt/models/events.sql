SELECT
  *,
  {% if target.type == 'fabric' -%}
  CONCAT('https://placehold.co/300x100?text=id%20', event) as image_url,
  CONCAT('{"event":"', event, '","event_id":', {{ cast_string('event_id') }}, ',"properties":{"source":"demo","is_song_played":',
    CASE WHEN event = 'song_played' THEN 'true' ELSE 'false' END,
    ',"tags":["raw","json","demo"],"nested":{"image_url":"',
    'https://placehold.co/300x100?text=id%20', event, '"}}}') as event_properties_json
  {%- else -%}
  'https://placehold.co/300x100?text=id%20' || event as image_url,
  '{"event":"' || event || '","event_id":' || {{ cast_string('event_id') }} || ',"properties":{"source":"demo","is_song_played":' ||
    CASE WHEN event = 'song_played' THEN 'true' ELSE 'false' END ||
    ',"tags":["raw","json","demo"],"nested":{"image_url":"' ||
    'https://placehold.co/300x100?text=id%20' || event || '"}}}' as event_properties_json
  {%- endif %}
FROM
{% if target.type in ['databricks', 'spark'] %}
  -- The seed loads these as text here; see data/seeds.yml.
  (
    SELECT
      * EXCEPT (timestamp_tz, timestamp_ntz, timestamp_ltz),
      to_timestamp(timestamp_tz, 'yyyy-MM-dd HH:mm xxx') AS timestamp_tz,
      to_timestamp(timestamp_ntz, 'yyyy-MM-dd HH:mm xxx') AS timestamp_ntz,
      to_timestamp(timestamp_ltz, 'yyyy-MM-dd HH:mm xxx') AS timestamp_ltz
    FROM {{ ref('raw_events') }}
  ) AS raw_events
{% elif target.type == 'fabric' %}
  -- The seed loads these as text here; the offset is dropped, as Postgres does.
  (
    SELECT
      event_id,
      CAST(LEFT(timestamp_tz, 16) AS DATETIME2(6)) AS timestamp_tz,
      CAST(LEFT(timestamp_ntz, 16) AS DATETIME2(6)) AS timestamp_ntz,
      CAST(LEFT(timestamp_ltz, 16) AS DATETIME2(6)) AS timestamp_ltz,
      date,
      event
    FROM {{ ref('raw_events') }}
  ) AS raw_events
{% else %}
  {{ ref('raw_events') }}
{% endif %}
