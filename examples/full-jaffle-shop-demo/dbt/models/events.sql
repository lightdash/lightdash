SELECT
  *,
  'https://placehold.co/300x100?text=id%20' || event as image_url,
  '{"event":"' || event || '","event_id":' || {{ cast_string('event_id') }} || ',"properties":{"source":"demo","is_song_played":' ||
    CASE WHEN event = 'song_played' THEN 'true' ELSE 'false' END ||
    ',"tags":["raw","json","demo"],"nested":{"image_url":"' ||
    'https://placehold.co/300x100?text=id%20' || event || '"}}}' as event_properties_json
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
{% else %}
  {{ ref('raw_events') }}
{% endif %}
