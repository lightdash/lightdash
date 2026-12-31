{#
  Cross-warehouse SQL helpers. The models are written for Postgres; each macro
  adds a branch only where a warehouse rejects the Postgres form or silently
  changes its meaning.
#}

{# Cast to numeric/double #}
{# Snowflake and Databricks default NUMERIC to scale 0, which drops decimals. #}
{% macro cast_numeric(column) %}
  {% if target.type == 'trino' or target.type == 'athena' %}
    CAST({{ column }} AS DOUBLE)
  {% elif target.type == 'bigquery' %}
    CAST({{ column }} AS NUMERIC)
  {% elif target.type == 'snowflake' %}
    {{ column }}::float
  {% elif target.type in ['databricks', 'spark'] %}
    CAST({{ column }} AS DOUBLE)
  {% elif target.type == 'clickhouse' %}
    CAST({{ column }} AS Nullable(Float64))
  {% elif target.type == 'fabric' %}
    CAST({{ column }} AS FLOAT)
  {% else %}
    {{ column }}::numeric
  {% endif %}
{% endmacro %}

{# Cast to date #}
{% macro cast_date(column) %}
  {% if target.type in ['trino', 'athena', 'bigquery', 'fabric'] %}
    CAST({{ column }} AS DATE)
  {% else %}
    {{ column }}::date
  {% endif %}
{% endmacro %}

{# Cast to timestamp #}
{% macro cast_timestamp(column) %}
  {% if target.type in ['trino', 'athena', 'bigquery'] %}
    CAST({{ column }} AS TIMESTAMP)
  {% elif target.type == 'fabric' %}
    CAST({{ column }} AS DATETIME2(6))
  {% else %}
    {{ column }}::timestamp
  {% endif %}
{% endmacro %}

{# Cast to integer #}
{% macro cast_integer(column) %}
  {% if target.type == 'trino' or target.type == 'athena' %}
    CAST({{ column }} AS INTEGER)
  {% elif target.type == 'bigquery' %}
    CAST({{ column }} AS INT64)
  {% elif target.type == 'clickhouse' %}
    CAST({{ column }} AS Nullable(Int32))
  {% elif target.type == 'fabric' %}
    CAST({{ column }} AS INT)
  {% else %}
    {{ column }}::integer
  {% endif %}
{% endmacro %}

{# Cast to boolean #}
{% macro cast_boolean(column) %}
  {% if target.type == 'trino' or target.type == 'athena' %}
    CAST({{ column }} AS BOOLEAN)
  {% elif target.type == 'bigquery' %}
    CAST({{ column }} AS BOOL)
  {% elif target.type == 'fabric' %}
    CAST({{ column }} AS BIT)
  {% else %}
    {{ column }}::boolean
  {% endif %}
{% endmacro %}

{# Cast to string #}
{% macro cast_string(column) %}
  {% if target.type in ['bigquery', 'databricks', 'spark'] %}
    CAST({{ column }} AS STRING)
  {% elif target.type == 'clickhouse' %}
    toString({{ column }})
  {% elif target.type == 'fabric' %}
    {# T-SQL truncates a length-less VARCHAR cast to 30 characters. #}
    CAST({{ column }} AS VARCHAR(8000))
  {% else %}
    CAST({{ column }} AS VARCHAR)
  {% endif %}
{% endmacro %}

{# Cast to time. Warehouses that cannot load the seed's "7:01 AM" values as TIME keep them as text. #}
{% macro cast_time(column) %}
  {% if target.type in ['trino', 'athena', 'bigquery', 'databricks', 'spark', 'clickhouse'] %}
    {{ cast_string(column) }}
  {% elif target.type == 'fabric' %}
    CAST({{ column }} AS TIME(6))
  {% else %}
    {{ column }}::time
  {% endif %}
{% endmacro %}

{# Cast to json - Athena uses JSON type but different syntax #}
{% macro cast_json(column) %}
  {% if target.type == 'trino' or target.type == 'athena' %}
    CAST({{ column }} AS JSON)
  {% elif target.type == 'bigquery' %}
    SAFE.PARSE_JSON(CAST({{ column }} AS STRING))
  {% elif target.type == 'fabric' %}
    {# Fabric Warehouse has no JSON type; JSON stays text. #}
    {{ cast_string(column) }}
  {% else %}
    {{ column }}::json
  {% endif %}
{% endmacro %}

{# Cast to decimal #}
{% macro cast_decimal(column) %}
  {{ cast_numeric(column) }}
{% endmacro %}

{# Whole days from date2 to date1 #}
{% macro date_diff_days(date1, date2) %}
  {% if target.type == 'trino' or target.type == 'athena' %}
    DATE_DIFF('day', CAST({{ date2 }} AS DATE), CAST({{ date1 }} AS DATE))
  {% elif target.type == 'bigquery' %}
    DATE_DIFF(CAST({{ date1 }} AS DATE), CAST({{ date2 }} AS DATE), DAY)
  {% elif target.type in ['databricks', 'spark'] %}
    DATEDIFF(CAST({{ date1 }} AS DATE), CAST({{ date2 }} AS DATE))
  {% elif target.type == 'snowflake' %}
    DATEDIFF('day', ({{ date2 }})::date, ({{ date1 }})::date)
  {% elif target.type == 'clickhouse' %}
    dateDiff('day', toDate({{ date2 }}), toDate({{ date1 }}))
  {% elif target.type == 'fabric' %}
    DATEDIFF(day, CAST({{ fabric_current_date(date2) }} AS DATE), CAST({{ fabric_current_date(date1) }} AS DATE))
  {% else %}
    (({{ date1 }})::date - ({{ date2 }})::date)
  {% endif %}
{% endmacro %}

{# Timestamp difference in days #}
{% macro timestamp_diff_days(ts1, ts2) %}
  {% if target.type == 'trino' or target.type == 'athena' %}
    DATE_DIFF('day', CAST({{ ts2 }} AS TIMESTAMP), CAST({{ ts1 }} AS TIMESTAMP))
  {% elif target.type == 'bigquery' %}
    TIMESTAMP_DIFF(CAST({{ ts1 }} AS TIMESTAMP), CAST({{ ts2 }} AS TIMESTAMP), DAY)
  {% elif target.type in ['databricks', 'spark'] %}
    DATEDIFF(CAST({{ ts1 }} AS TIMESTAMP), CAST({{ ts2 }} AS TIMESTAMP))
  {% elif target.type == 'snowflake' %}
    DATEDIFF('day', ({{ ts2 }})::timestamp, ({{ ts1 }})::timestamp)
  {% elif target.type == 'clickhouse' %}
    dateDiff('day', toDateTime({{ ts2 }}), toDateTime({{ ts1 }}))
  {% elif target.type == 'fabric' %}
    DATEDIFF(day, CAST({{ ts2 }} AS DATETIME2(6)), CAST({{ ts1 }} AS DATETIME2(6)))
  {% else %}
    EXTRACT(day FROM {{ ts1 }}::timestamp - {{ ts2 }}::timestamp)
  {% endif %}
{% endmacro %}

{# Hours from start_ts to end_ts, with a fractional part #}
{% macro timestamp_diff_hours(end_ts, start_ts) %}
  {% if target.type == 'trino' or target.type == 'athena' %}
    DATE_DIFF('second', {{ start_ts }}, {{ end_ts }}) / 3600.0
  {% elif target.type == 'bigquery' %}
    TIMESTAMP_DIFF({{ end_ts }}, {{ start_ts }}, SECOND) / 3600.0
  {% elif target.type in ['databricks', 'spark'] %}
    (unix_timestamp({{ end_ts }}) - unix_timestamp({{ start_ts }})) / 3600.0
  {% elif target.type == 'snowflake' %}
    DATEDIFF('second', {{ start_ts }}, {{ end_ts }}) / 3600.0
  {% elif target.type == 'clickhouse' %}
    dateDiff('second', {{ start_ts }}, {{ end_ts }}) / 3600.0
  {% elif target.type == 'fabric' %}
    DATEDIFF(second, {{ start_ts }}, {{ end_ts }}) / 3600.0
  {% else %}
    extract(epoch from ({{ end_ts }} - {{ start_ts }}))/3600
  {% endif %}
{% endmacro %}

{# Date plus a number of days #}
{% macro add_days(date_col, days) %}
  {% if target.type == 'trino' or target.type == 'athena' %}
    DATE_ADD('day', {{ days }}, {{ date_col }})
  {% elif target.type == 'bigquery' %}
    DATE_ADD({{ date_col }}, INTERVAL {{ days }} DAY)
  {% elif target.type in ['databricks', 'spark'] %}
    DATE_ADD({{ date_col }}, {{ days }})
  {% elif target.type == 'snowflake' %}
    DATEADD('day', {{ days }}, {{ date_col }})
  {% elif target.type == 'clickhouse' %}
    addDays({{ date_col }}, {{ days }})
  {% elif target.type == 'fabric' %}
    DATEADD(day, {{ days }}, {{ fabric_current_date(date_col) }})
  {% else %}
    ({{ date_col }} + {{ days }})
  {% endif %}
{% endmacro %}

{# Age in years - PostgreSQL age() function equivalent #}
{% macro age_years(date_col) %}
  {% if target.type == 'trino' or target.type == 'athena' %}
    DATE_DIFF('year', CAST({{ date_col }} AS DATE), CURRENT_DATE)
  {% elif target.type == 'bigquery' %}
    DATE_DIFF(CURRENT_DATE(), CAST({{ date_col }} AS DATE), YEAR)
      - IF(FORMAT_DATE('%m%d', CURRENT_DATE()) < FORMAT_DATE('%m%d', CAST({{ date_col }} AS DATE)), 1, 0)
  {% elif target.type in ['databricks', 'spark', 'snowflake'] %}
    FLOOR(MONTHS_BETWEEN(CURRENT_DATE, CAST({{ date_col }} AS DATE)) / 12)
  {% elif target.type == 'clickhouse' %}
    age('year', toDate({{ date_col }}), today())
  {% elif target.type == 'fabric' %}
    FLOOR(DATEDIFF(day, CAST({{ date_col }} AS DATE), GETDATE()) / 365.25)
  {% else %}
    date_part('year', age(current_date, {{ date_col }}::date))
  {% endif %}
{% endmacro %}

{# Cast to float #}
{% macro cast_float(column) %}
  {% if target.type == 'trino' or target.type == 'athena' %}
    CAST({{ column }} AS DOUBLE)
  {% elif target.type == 'bigquery' %}
    CAST({{ column }} AS FLOAT64)
  {% elif target.type == 'fabric' %}
    CAST({{ column }} AS FLOAT)
  {% else %}
    {{ column }}::float
  {% endif %}
{% endmacro %}

{# Extract string from JSON - PostgreSQL ->>'key' works on both json and jsonb #}
{# Wrapped in parentheses to ensure correct operator precedence when casting result #}
{# Outside Postgres the seed column is text, so each branch parses it first. #}
{% macro json_extract_string(column, key) %}
  {% if target.type == 'trino' or target.type == 'athena' %}
    JSON_EXTRACT_SCALAR(CAST({{ column }} AS JSON), '$.{{ key }}')
  {% elif target.type == 'bigquery' %}
    JSON_VALUE({{ column }}, '$.{{ key }}')
  {% elif target.type == 'fabric' %}
    {# JSON_VALUE returns nvarchar, which Fabric Warehouse tables cannot store. #}
    CAST(JSON_VALUE({{ column }}, '$.{{ key }}') AS VARCHAR(8000))
  {% elif target.type in ['databricks', 'spark'] %}
    get_json_object({{ column }}, '$.{{ key }}')
  {% elif target.type == 'snowflake' %}
    (GET_PATH(TRY_PARSE_JSON({{ column }}), '{{ key }}')::string)
  {% elif target.type == 'clickhouse' %}
    nullIf(JSON_VALUE({{ column }}, '$.{{ key }}'), '')
  {% else %}
    ({{ column }}->>'{{ key }}')
  {% endif %}
{% endmacro %}

{# Comma-separated distinct values of a column within a group #}
{% macro string_agg_distinct(column) %}
  {% if target.type == 'trino' or target.type == 'athena' %}
    array_join(array_agg(distinct {{ column }}), ', ')
  {% elif target.type in ['databricks', 'spark'] %}
    array_join(collect_set({{ column }}), ', ')
  {% elif target.type == 'snowflake' %}
    listagg(distinct {{ column }}, ', ')
  {% elif target.type == 'clickhouse' %}
    arrayStringConcat(groupUniqArray({{ column }}), ', ')
  {% elif target.type == 'fabric' %}
    {# T-SQL STRING_AGG has no DISTINCT, so repeated values are kept. #}
    STRING_AGG(CAST({{ column }} AS VARCHAR(8000)), ', ')
  {% else %}
    string_agg(distinct {{ column }}, ', ')
  {% endif %}
{% endmacro %}

{# Full weekday name of a date, for example "Monday" #}
{% macro day_name(date_col) %}
  {% if target.type == 'trino' or target.type == 'athena' %}
    date_format({{ date_col }}, '%W')
  {% elif target.type == 'duckdb' %}
    strftime({{ date_col }}, '%A')
  {% elif target.type == 'bigquery' %}
    FORMAT_DATE('%A', {{ date_col }})
  {% elif target.type in ['databricks', 'spark'] %}
    date_format({{ date_col }}, 'EEEE')
  {% elif target.type == 'snowflake' %}
    DECODE(DAYOFWEEKISO({{ date_col }}), 1, 'Monday', 2, 'Tuesday', 3, 'Wednesday', 4, 'Thursday', 5, 'Friday', 6, 'Saturday', 7, 'Sunday')
  {% elif target.type == 'clickhouse' %}
    dateName('weekday', {{ date_col }})
  {% elif target.type == 'fabric' %}
    CAST(DATENAME(weekday, {{ date_col }}) AS VARCHAR(30))
  {% else %}
    to_char({{ date_col }}, 'Day')
  {% endif %}
{% endmacro %}

{# Models pass a bare current_date, which Fabric Warehouse does not accept. #}
{% macro fabric_current_date(expression) %}{{ 'CAST(GETDATE() AS DATE)' if expression | lower | trim == 'current_date' else expression }}{% endmacro %}

{# Today's date. #}
{% macro today() %}{{ 'CAST(GETDATE() AS DATE)' if target.type == 'fabric' else 'current_date' }}{% endmacro %}

{# Boolean column as a predicate; T-SQL bit columns need an explicit comparison. #}
{% macro is_true(column) %}{{ column ~ ' = 1' if target.type == 'fabric' else column }}{% endmacro %}
{# Boolean literal; T-SQL has no true/false keywords. #}
{% macro bool_literal(value) %}{{ ('CAST(' ~ (1 if value else 0) ~ ' AS BIT)') if target.type == 'fabric' else ('true' if value else 'false') }}{% endmacro %}
{% macro is_false(column) %}{{ column ~ ' = 0' if target.type == 'fabric' else 'not ' ~ column }}{% endmacro %}

{# A date part as a number; T-SQL has no EXTRACT. #}
{% macro extract_part(part, column) %}{{ 'DATEPART(' ~ part ~ ', ' ~ column ~ ')' if target.type == 'fabric' else 'extract(' ~ part ~ ' from ' ~ column ~ ')' }}{% endmacro %}

{# Column name that is a reserved word in T-SQL. #}
{% macro reserved_column(name) %}{{ '"' ~ name ~ '"' if target.type == 'fabric' else name }}{% endmacro %}

{# Unsupported feature placeholder #}
{% macro unsupported(feature_name) %}
  {% if target.type == 'trino' or target.type == 'athena' %}
    NULL {# {{ feature_name }} not supported in Athena/Trino #}
  {% else %}
    {{ caller() }}
  {% endif %}
{% endmacro %}
