# Metrics Reference

Metrics are aggregated calculations performed on your data. They answer questions like "how much?", "how many?", and "what's the average?".

## Metric Locations

Metrics can be defined in two places:

### 1. Column-Level Metrics (Recommended)

Tied to a specific column:

```yaml
columns:
  - name: amount
    meta:
      dimension:
        type: number
      metrics:
        total_amount:
          type: sum
        average_amount:
          type: average
```

### 2. Model-Level Metrics

Independent metrics with custom SQL:

```yaml
models:
  - name: orders
    meta:
      metrics:
        revenue_per_customer:
          type: number
          sql: "SUM(${TABLE}.amount) / COUNT(DISTINCT ${TABLE}.customer_id)"
```

## Metric Types

### Aggregation Metrics

| Type | Description | Requires SQL |
|------|-------------|--------------|
| `count` | Count all rows | No |
| `count_distinct` | Count unique values | No |
| `sum` | Sum of values | No |
| `sum_distinct` | Sum after de-duplicating rows by `distinct_keys` | No (needs `distinct_keys:`) |
| `average` | Mean of values | No |
| `average_distinct` | Mean (average) after de-duplicating rows by `distinct_keys` | No (needs `distinct_keys:`) |
| `min` | Minimum value | No |
| `max` | Maximum value | No |
| `percentile` | Percentile value | No (needs `percentile:`) |
| `median` | Median value (50th percentile) | No |

### Custom SQL Metrics

| Type | Description | Requires SQL |
|------|-------------|--------------|
| `number` | Custom numeric calculation | Yes |
| `string` | Custom string result | Yes |
| `date` | Custom date result | Yes |
| `timestamp` | Custom timestamp result | Yes |
| `boolean` | Custom boolean result | Yes |

### Derived Metrics

| Type | Description |
|------|-------------|
| `percent_of_previous` | Percentage change from previous row |
| `percent_of_total` | Percentage of column total |
| `running_total` | Cumulative sum |

### Choosing a Metric for a Non-Standard Grain

Some values need more than a plain aggregation. Pick the metric property by the question you need to answer:

| Need | Use |
|------|-----|
| A balance, inventory level, headcount, or other snapshot value that must not add up across time | [`semi_additive`](#semi-additive-metrics) |
| A per-entity average, such as average revenue per customer | [`level_of_detail`](#level-of-detail-metrics) with `include` |
| A denominator for a share of total, or a value that ignores a selected dimension | [`level_of_detail`](#level-of-detail-metrics) with `exclude` or `fixed` |
| A value repeated on several rows that must count once per key | [`sum_distinct` or `average_distinct`](#distinct-aggregation-configuration) |

Define these values as metrics. Don't pre-compute a latest balance, a per-customer total, or a group total as a column in a dbt model: a pre-computed column can't follow the dimensions and filters of each query. Pre-compute a total only when it must ignore the query's filters.

## Configuration Options

### Basic Configuration

```yaml
metrics:
  total_revenue:
    type: sum
    label: "Total Revenue"
    description: "Sum of all order amounts"
    hidden: false
```

### Formatting

```yaml
metrics:
  total_revenue:
    type: sum
    round: 2                    # Decimal places
    format: "usd"               # Format preset
    compact: "millions"         # Compact display
```

**Format Presets:**
- Currency: `usd`, `gbp`, `eur`
- Percentage: `percent`
- Distance: `km`, `mi`
- ID: `id` (no formatting)

**Compact Options:**
- Numbers: `thousands`, `millions`, `billions`, `trillions`
- Bytes: `kilobytes`, `megabytes`, `gigabytes`, `terabytes`

### Percentile Configuration

```yaml
metrics:
  p95_response_time:
    type: percentile
    percentile: 95              # Required for percentile type
    label: "P95 Response Time"
```

### Distinct Aggregation Configuration

`sum_distinct` and `average_distinct` aggregate a column **after de-duplicating rows by one or more dimensions**. Useful for wide tables where a value is repeated across multiple rows (e.g. an order total denormalized onto every line item) and you want to count it only once per `distinct_keys` value.

`distinct_keys` accepts a single dimension reference or a list:

```yaml
columns:
  - name: order_total
    meta:
      dimension:
        type: number
      metrics:
        # Single key — sum each order_id once
        revenue:
          type: sum_distinct
          distinct_keys: order_id

        # Composite key — array form
        revenue_by_order_and_currency:
          type: sum_distinct
          distinct_keys:
            - order_id
            - currency_code

        # Same syntax for averages
        average_order_value:
          type: average_distinct
          distinct_keys: order_id
```

Defined at the model level with `sql:` (not tied to a single column):

```yaml
models:
  - name: order_lines
    meta:
      metrics:
        revenue:
          type: sum_distinct
          sql: "${TABLE}.order_total"
          distinct_keys: order_id

        average_order_value:
          type: average_distinct
          sql: "${TABLE}.order_total"
          distinct_keys: order_id
```

### Semi-Additive Metrics

A semi-additive metric adds up across most dimensions but not across time. Account balances, inventory levels, and headcount are typical examples: the sum of a balance across accounts is meaningful, but the sum across days isn't. To aggregate only the rows at the last or first value of a time dimension, add `semi_additive`.

The examples in this section and the next use dbt `meta:`. For dbt 1.10+ or dbt Fusion, nest the same properties under `config: meta:`. In pure Lightdash YAML, put `metrics:` at the top level of the model.

```yaml
models:
  - name: balances
    meta:
      metrics:
        # Sum of the balances on the last snapshot date
        ending_balance:
          type: sum
          sql: "${TABLE}.balance"
          semi_additive:
            time_dimension: snapshot_date

        # Sum of the balances on the first snapshot date
        opening_balance:
          type: sum
          sql: "${TABLE}.balance"
          semi_additive:
            time_dimension: snapshot_date
            position: first

        # Sum of each account's own latest balance
        latest_balance:
          type: sum
          sql: "${TABLE}.balance"
          semi_additive:
            time_dimension: snapshot_date
            group_by: [account_id]
```

| Property | Required | Description |
| -------- | -------- | ----------- |
| `time_dimension` | Yes | The dimension that the metric isn't additive across. To reference a joined table's dimension, use `table.dimension`. |
| `position` | No | `last` or `first`. Default: `last`. |
| `group_by` | No | One dimension or a list of dimensions that identify an entity. The metric picks the last row per entity instead of per result row. |

The metric picks the last date as follows:

- The query's dimension filters apply first. With a date filter, the metric uses the last date inside the filtered range.
- The metric picks the last date separately for each result row. To get one ending balance per month, group by month.
- Without `group_by`, the metric leaves out an entity that has no row on that date. If the table has rows only on the days when a value changed, set `group_by`.
- The last date is the last date that has a row, even when the metric's value on that row is null or the metric's own `filters` exclude the row.

### Level of Detail Metrics

A level of detail metric aggregates at its own grain instead of the dimensions selected in the query. Add `level_of_detail` with exactly one of `fixed`, `include`, or `exclude`. Each one takes one dimension or a list of dimensions. To reference a joined table's dimension, use `table.dimension`.

```yaml
models:
  - name: orders
    meta:
      metrics:
        # include: total per customer, then averaged over the customers in each result row
        average_customer_revenue:
          type: sum
          sql: "${TABLE}.amount"
          level_of_detail:
            include: [customers.customer_id]
            aggregate: average

        # fixed: always the total of the row's region, whatever else is selected
        region_revenue:
          type: sum
          sql: "${TABLE}.amount"
          level_of_detail:
            fixed: [customers.region]

        # fixed with no dimensions: the grand total on every row
        overall_revenue:
          type: sum
          sql: "${TABLE}.amount"
          level_of_detail:
            fixed: []

        # exclude: the total across all values of a selected dimension
        revenue_all_categories:
          type: sum
          sql: "${TABLE}.amount"
          level_of_detail:
            exclude: [category]

        # Ratios combine a regular metric with a level of detail metric
        share_of_revenue:
          type: number
          sql: "${total_revenue} / NULLIF(${revenue_all_categories}, 0)"
          format: percent
```

| Property    | Description |
| ----------- | ----------- |
| `fixed`     | Aggregates at exactly these dimensions and ignores the selected dimensions. An empty list (`[]`) gives the grand total. |
| `include`   | Aggregates at the selected dimensions plus these dimensions, then re-aggregates to the selected dimensions. |
| `exclude`   | Aggregates at the selected dimensions minus these dimensions. The value repeats on every row that shares the remaining dimensions. An excluded dimension that isn't selected has no effect. If you exclude a date dimension (`order_date`), the metric excludes all of its time intervals. If you exclude one interval (`order_date_month`), the metric excludes only that interval. |
| `aggregate` | The function that re-aggregates grain values: `sum`, `average`, `min`, `max`, `count`, or `median`. Default: `sum` for `sum`, `count`, and `count_distinct` metrics, `min` for `min`, `max` for `max`, and `average` for other types. |

`aggregate` applies only when the metric's grain is finer than the result, or unrelated to the result. A result row then covers several grain values, and the metric counts each value once.

For `fixed`, `include`, and `exclude`, the query's dimension filters apply before the metric aggregates. A `fixed` metric therefore changes when you filter the query. If a total must ignore a filter, pre-compute it as a column in the dbt model instead.

### Limits of Semi-Additive and Level of Detail Metrics

- Supported metric types: `sum`, `count`, `count_distinct`, `average`, `min`, `max`, `median`, and `percentile`.
- A metric can't set both `semi_additive` and `level_of_detail`, and you can't build a level of detail metric on another level of detail metric.
- As with every other metric, fan-out protection needs a `primary_key` on the metric's table.
- Period-over-period comparisons of these metrics return an error.
- You can't query these metrics together with a `type: number` metric that wraps another metric in an aggregate function, such as `sum(${max_metric})`.
- Pre-aggregates never serve these metrics. A query that selects one runs on the warehouse.
- Only metrics in model YAML can use these properties. Custom metrics that you create in the Explore view or send in a query (`additionalMetrics` in chart YAML) can't.
- **View underlying data** on a semi-additive metric shows only the rows on the first or last date. On a level of detail metric, it shows the rows of the selected cell, which can be fewer than the rows the value was computed from.
- Each metric adds one scan of the joined tables to the query.

### Metric Filters

Apply filters to specific metrics:

```yaml
metrics:
  completed_orders:
    type: count
    label: "Completed Orders"
    filters:
      - status: "completed"

  # Multiple filter conditions
  high_value_completed:
    type: count
    filters:
      - status: "completed"
      - amount: "> 1000"
```

**Filter Operators:**
- Equality: `value`, `"value"`
- Comparison: `"> 100"`, `"< 50"`, `">= 10"`, `"<= 100"`
- Multiple values: `["value1", "value2"]`
- Null checks: `"null"`, `"!null"`
- Date intervals: `"inThePast N days"`, `"inTheNext N months"` (supports: `days`, `weeks`, `months`, `quarters`, `years`)
- Completed periods: `"inThePast N completed months"`, `"inTheNext N completed weeks"` (whole periods only, so the current partial period is left out)
- Current period: `"inTheCurrent month"`, `"notInTheCurrent quarter"` (supports: `day`, `week`, `month`, `quarter`, `year`)
- Current period to date: `"inTheCurrent month to date"`, `"inTheCurrent month to date excluding today"` (supports: `week`, `month`, `quarter`, `year`)

**Date filter examples:**

```yaml
metrics:
  recent_orders:
    type: count
    filters:
      - created_at: "inThePast 30 days"

  orders_last_3_full_months:
    type: count
    filters:
      - created_at: "inThePast 3 completed months"

  upcoming_renewals:
    type: count
    filters:
      - renewal_date: "inTheNext 7 days"

  orders_this_month:
    type: count
    filters:
      - created_at: "inTheCurrent month"

  orders_month_to_date:
    type: count
    filters:
      - created_at: "inTheCurrent month to date"

  orders_month_to_date_full_days:
    type: count
    filters:
      - created_at: "inTheCurrent month to date excluding today"
```

`inTheCurrent month` covers the whole calendar month, including future-dated rows. Add `to date` to end the range at today, and `excluding today` to end it at yesterday so the current partial day is left out. The `to date` suffix is only valid for `week`, `month`, `quarter` and `year`.

### Show Underlying Values

Configure which fields appear when users drill into a metric:

```yaml
metrics:
  total_revenue:
    type: sum
    show_underlying_values:
      - order_id
      - customer_name
      - amount
      - created_at
```

### Organization

Use `groups` to organize metrics in the sidebar:

```yaml
metrics:
  total_revenue:
    type: sum
    groups:
      - "Revenue Metrics"
```

For hierarchical grouping, add multiple levels:

```yaml
metrics:
  total_revenue:
    type: sum
    groups:
      - "Financial"
      - "Revenue"
```

> **Note:** `group_label` is deprecated. Use `groups` instead.

### URLs

Add clickable links to metric values:

```yaml
metrics:
  order_count:
    type: count
    urls:
      - label: "View Orders"
        url: "/orders?customer_id=${row.customer_id}"
```

### Access Control

Metrics accept `required_attributes` and `any_attributes`.

- **Model-level metrics** (under the model's `meta.metrics`) use only their own keys. They inherit nothing from the columns their `sql` references, so set the keys on the metric (or the table) to restrict them.
- **Column-level metrics** (under a column's `meta.metrics`) inherit the parent dimension's `required_attributes` / `any_attributes`. Setting either key on the metric overrides that key; the other is still inherited.

```yaml
# dbt v1.9
meta:
  metrics:
    confidential_revenue:       # model-level: restricted by its own keys
      type: sum
      sql: ${TABLE}.revenue
      required_attributes:
        role: "finance"
columns:
  - name: salary
    meta:
      dimension:
        required_attributes:
          role: "hr"
      metrics:
        total_salary:           # inherits role: "hr"
          type: sum
        average_salary:         # overrides: visible to managers too
          type: average
          required_attributes:
            role: ["hr", "manager"]
```

### AI Hints

```yaml
metrics:
  total_revenue:
    type: sum
    ai_hint: "Primary revenue metric - use for financial reporting"
```

### Tags

```yaml
metrics:
  total_revenue:
    type: sum
    tags:
      - "finance"
      - "kpi"
```

### Default Time Dimension

Associate a metric with a time dimension:

```yaml
metrics:
  total_revenue:
    type: sum
    default_time_dimension:
      field: created_at
      interval: MONTH
```

## Custom SQL Metrics

### Model-Level Custom Metrics

```yaml
models:
  - name: orders
    meta:
      metrics:
        # Revenue per customer
        revenue_per_customer:
          type: number
          sql: "SUM(${TABLE}.amount) / NULLIF(COUNT(DISTINCT ${TABLE}.customer_id), 0)"
          round: 2
          format: "usd"

        # Conversion rate
        conversion_rate:
          type: number
          sql: "COUNT(CASE WHEN ${TABLE}.status = 'completed' THEN 1 END)::float / NULLIF(COUNT(*), 0) * 100"
          round: 1
          description: "Percentage of orders that completed"

        # Year-over-year growth (requires window functions)
        yoy_growth:
          type: number
          sql: |
            (SUM(${TABLE}.amount) - LAG(SUM(${TABLE}.amount)) OVER (ORDER BY DATE_TRUNC('year', ${TABLE}.created_at)))
            / NULLIF(LAG(SUM(${TABLE}.amount)) OVER (ORDER BY DATE_TRUNC('year', ${TABLE}.created_at)), 0) * 100
```

### Referencing Other Tables

Use table references in SQL:

```yaml
metrics:
  customer_order_total:
    type: number
    sql: "SUM(${orders.amount})"  # Reference joined table
```

## Complete Examples

### E-commerce Metrics

```yaml
columns:
  - name: amount
    meta:
      dimension:
        type: number
        format: "usd"
      metrics:
        total_revenue:
          type: sum
          label: "Total Revenue"
          description: "Sum of all order amounts"
          format: "usd"
          round: 2
          show_underlying_values:
            - order_id
            - customer_name
            - amount
          groups:
            - "Revenue"

        average_order_value:
          type: average
          label: "Average Order Value"
          description: "Mean order amount"
          format: "usd"
          round: 2
          groups:
            - "Revenue"

        max_order:
          type: max
          label: "Largest Order"
          format: "usd"
          groups:
            - "Revenue"

  - name: order_id
    meta:
      dimension:
        type: string
      metrics:
        order_count:
          type: count
          label: "Total Orders"
          groups:
            - "Volume"

        unique_customers:
          type: count_distinct
          sql: "${TABLE}.customer_id"
          label: "Unique Customers"
          groups:
            - "Volume"
```

### SaaS Metrics

```yaml
models:
  - name: subscriptions
    meta:
      metrics:
        mrr:
          type: sum
          sql: "${TABLE}.monthly_amount"
          label: "MRR"
          description: "Monthly Recurring Revenue"
          format: "usd"
          compact: "thousands"

        arr:
          type: number
          sql: "SUM(${TABLE}.monthly_amount) * 12"
          label: "ARR"
          description: "Annual Recurring Revenue"
          format: "usd"
          compact: "millions"

        churn_rate:
          type: number
          sql: |
            COUNT(CASE WHEN ${TABLE}.status = 'churned' THEN 1 END)::float
            / NULLIF(COUNT(*), 0) * 100
          label: "Churn Rate"
          round: 2
          description: "Percentage of churned subscriptions"

        avg_contract_value:
          type: average
          sql: "${TABLE}.contract_value"
          label: "ACV"
          description: "Average Contract Value"
          format: "usd"

    columns:
      - name: customer_id
        meta:
          dimension:
            type: string
          metrics:
            customer_count:
              type: count_distinct
              label: "Total Customers"

      - name: contract_value
        meta:
          dimension:
            type: number
            format: "usd"
          metrics:
            total_contract_value:
              type: sum
            median_contract_value:
              type: median
            p90_contract_value:
              type: percentile
              percentile: 90
```

### Marketing Metrics

```yaml
models:
  - name: campaigns
    meta:
      metrics:
        total_spend:
          type: sum
          sql: "${TABLE}.spend"
          format: "usd"

        total_conversions:
          type: sum
          sql: "${TABLE}.conversions"

        cpa:
          type: number
          sql: "SUM(${TABLE}.spend) / NULLIF(SUM(${TABLE}.conversions), 0)"
          label: "Cost Per Acquisition"
          format: "usd"
          round: 2

        roas:
          type: number
          sql: "SUM(${TABLE}.revenue) / NULLIF(SUM(${TABLE}.spend), 0)"
          label: "ROAS"
          description: "Return on Ad Spend"
          round: 2

        ctr:
          type: number
          sql: "SUM(${TABLE}.clicks)::float / NULLIF(SUM(${TABLE}.impressions), 0) * 100"
          label: "Click-Through Rate"
          round: 2
          description: "Percentage of impressions that resulted in clicks"
```

## Best Practices

1. **Use column-level metrics when possible**: Ties metrics to their source data
2. **Add meaningful descriptions**: Help users understand calculations
3. **Set appropriate rounding**: Usually 0-2 decimal places
4. **Use format presets**: Consistent display across metrics
5. **Configure show_underlying_values**: Enable useful drill-down
6. **Group related metrics**: Use `groups` for organization (supports hierarchical grouping)
7. **Handle division by zero**: Use NULLIF in custom SQL
8. **Use filters for variants**: Create filtered versions of metrics
9. **Add AI hints**: Help AI assistants use metrics correctly
10. **Cast types explicitly**: Ensure correct aggregation (e.g., `::float`)