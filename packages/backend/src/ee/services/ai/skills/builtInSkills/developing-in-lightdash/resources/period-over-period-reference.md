---
name: period-over-period-reference
description: Period over period comparison configuration for Lightdash chart JSON.
---

# Period over Period (PoP) Comparison Reference

## Overview

Period over Period comparison adds a "previous period" version of any metric to your chart. For example, show this month's revenue alongside last month's revenue, or this year's order count next to last year's.

PoP is implemented through **additional metrics** in the `metricQuery`. Define an additional metric with `generationType: "periodOverPeriod"` that references a base metric and a time dimension, then Lightdash offsets the time window to pull comparison data.

## Supported Granularities

| Granularity | Example Comparison           |
| ----------- | ---------------------------- |
| `DAY`       | Yesterday vs today           |
| `WEEK`      | Last week vs this week       |
| `MONTH`     | Last month vs this month     |
| `QUARTER`   | Last quarter vs this quarter |
| `YEAR`      | Last year vs this year       |

## JSON Structure

### The PoP Additional Metric

Add a PoP metric to `metricQuery.additionalMetrics`:

```json
{
    "metricQuery": {
        "additionalMetrics": [
            {
                "baseMetricId": "<explore>_<base_metric_name>",
                "generationType": "periodOverPeriod",
                "granularity": "YEAR",
                "hidden": true,
                "label": "Order Count (Previous year)",
                "name": "<metric_name>__pop__<granularity>_<offset>__<hash>",
                "periodOffset": 1,
                "sql": "${TABLE}.column_name",
                "table": "<explore_name>",
                "timeDimensionId": "<explore>_<time_dim>_<grain>",
                "type": "count"
            }
        ]
    }
}
```

### Including the PoP Metric in the Query

The PoP metric's field ID must appear in `metricQuery.metrics`:

```json
{
    "metricQuery": {
        "metrics": [
            "country_orders_order_count",
            "country_orders_order_count__pop__year_1__lqse0r"
        ]
    }
}
```

The field ID format is `<table>_<metric_name>` where `<metric_name>` is the deterministic name from the additional metric.

## Key Properties

| Property          | Required | Description                                                            |
| ----------------- | -------- | ---------------------------------------------------------------------- |
| `baseMetricId`    | Yes      | Field ID of the original metric (e.g. `orders_total_revenue`)          |
| `generationType`  | Yes      | Must be `periodOverPeriod`                                             |
| `granularity`     | Yes      | Time granularity: `DAY`, `WEEK`, `MONTH`, `QUARTER`, `YEAR`            |
| `hidden`          | Yes      | Always `true`; PoP metrics don't appear in the sidebar                 |
| `label`           | Yes      | Display name (e.g. "Revenue (Previous month)")                         |
| `name`            | Yes      | Deterministic name with hash suffix                                    |
| `periodOffset`    | Yes      | Number of periods back (1 = previous period, 2 = two periods ago)      |
| `sql`             | Yes      | Same SQL expression as the base metric                                 |
| `table`           | Yes      | Table/explore name                                                     |
| `timeDimensionId` | Yes      | Field ID of the time dimension including grain suffix                  |
| `type`            | Yes      | Same aggregation type as base metric (`sum`, `count`, `average`, etc.) |
| `format`          | No       | Number format (e.g. `usd`, `percent`); copy from base metric           |
| `round`           | No       | Decimal places; copy from base metric                                  |

## Metric Name Generation

PoP metric names follow a deterministic pattern:

```text
<base_metric_name>__pop__<granularity>_<periodOffset>__<hash>
```

Where `<hash>` is a base-36 hash of `<timeDimensionId>|<granularity>|<periodOffset>`.

### Computing the Hash

Use `generateHashes` (native agent) or `generate_hashes` (MCP) with inputs formatted as `<timeDimensionId>|<granularity>|<periodOffset>`:

```json
{
    "inputs": ["country_orders_order_date_year|YEAR|1"]
}
```

## Complete Example: Year-over-Year Table Chart

```json
{
    "chartConfig": {
        "config": {
            "columns": {
                "country_orders_country": {
                    "frozen": true,
                    "name": "Country",
                    "visible": true
                },
                "country_orders_order_count": {
                    "name": "Order Count",
                    "visible": true
                },
                "country_orders_order_count__pop__year_1__lqse0r": {
                    "name": "Order Count (Previous Year)",
                    "visible": true
                },
                "country_orders_order_date_year": {
                    "name": "Year",
                    "visible": true
                }
            },
            "conditionalFormattings": [],
            "hideRowNumbers": false,
            "metricsAsRows": false,
            "showColumnCalculation": true,
            "showResultsTotal": false,
            "showRowCalculation": false,
            "showSubtotals": false,
            "showTableNames": false
        },
        "type": "table"
    },
    "contentType": "chart",
    "description": "Compares total order count per country across years using period-over-period comparison. Shows current year orders alongside previous year orders in a table.",
    "metricQuery": {
        "additionalMetrics": [
            {
                "baseMetricId": "country_orders_order_count",
                "generationType": "periodOverPeriod",
                "granularity": "YEAR",
                "hidden": true,
                "label": "Order Count (Previous year)",
                "name": "order_count__pop__year_1__lqse0r",
                "periodOffset": 1,
                "sql": "${TABLE}.order_id",
                "table": "country_orders",
                "timeDimensionId": "country_orders_order_date_year",
                "type": "count"
            }
        ],
        "customDimensions": [],
        "dimensions": [
            "country_orders_country",
            "country_orders_order_date_year"
        ],
        "exploreName": "country_orders",
        "filters": {},
        "limit": 500,
        "metrics": [
            "country_orders_order_count",
            "country_orders_order_count__pop__year_1__lqse0r"
        ],
        "sorts": [
            {
                "descending": true,
                "fieldId": "country_orders_order_date_year"
            },
            {
                "descending": false,
                "fieldId": "country_orders_country"
            }
        ],
        "tableCalculations": []
    },
    "name": "Country Orders - Year over Year Comparison",
    "slug": "country-orders-yoy-comparison",
    "spaceSlug": "jaffle-shop",
    "tableConfig": {
        "columnOrder": [
            "country_orders_country",
            "country_orders_order_date_year",
            "country_orders_order_count",
            "country_orders_order_count__pop__year_1__lqse0r"
        ]
    },
    "tableName": "country_orders",
    "version": 1
}
```

## Using PoP with Different Chart Types

### Table Charts

PoP columns appear as additional metric columns. Null values, where no comparison data exists, display as null. Use `showColumnCalculation: true` to show totals.

### Cartesian Charts (Line, Bar, Area)

Add the PoP metric to `layout.yField` and create a separate series in `eChartsConfig.series`:

```json
{
    "chartConfig": {
        "config": {
            "eChartsConfig": {
                "series": [
                    {
                        "encode": {
                            "xRef": {
                                "field": "orders_order_date_month"
                            },
                            "yRef": {
                                "field": "orders_total_revenue"
                            }
                        },
                        "type": "line"
                    },
                    {
                        "encode": {
                            "xRef": {
                                "field": "orders_order_date_month"
                            },
                            "yRef": {
                                "field": "orders_total_revenue__pop__month_1__<hash>"
                            }
                        },
                        "type": "line"
                    }
                ]
            },
            "layout": {
                "xField": "orders_order_date_month",
                "yField": [
                    "orders_total_revenue",
                    "orders_total_revenue__pop__month_1__<hash>"
                ]
            }
        },
        "type": "cartesian"
    }
}
```

### Big Number Charts

PoP can power the comparison value in big number charts, showing the delta from the previous period.

## Workflow: Adding PoP via UI then Managing as JSON

1. Create the base chart in the Lightdash UI
2. Click on a metric column header in the results table
3. Select **Add period comparison**
4. Set the offset, then click **Add comparison**. If only one eligible time dimension is available, it is selected automatically and shown as text rather than a dropdown. If multiple dimensions share the finest supported granularity, choose one from the **Time dimension** dropdown.
5. Read the chart JSON through content tools
6. The JSON will contain the complete `additionalMetrics` configuration
7. Manage via `editContent` patches going forward

Only dimensions at the finest supported time granularity in your results are eligible for comparison. For example, if you select both week and month, the comparison uses week. When the dropdown is shown, coarser dimensions are disabled because your results are grouped by a finer period.

## Common Patterns

### Month-over-Month Revenue

```json
{
    "additionalMetrics": [
        {
            "baseMetricId": "orders_total_revenue",
            "generationType": "periodOverPeriod",
            "granularity": "MONTH",
            "periodOffset": 1,
            "timeDimensionId": "orders_order_date_month"
        }
    ]
}
```

### Same Quarter Last Year

```json
{
    "additionalMetrics": [
        {
            "baseMetricId": "orders_total_revenue",
            "generationType": "periodOverPeriod",
            "granularity": "YEAR",
            "periodOffset": 1,
            "timeDimensionId": "orders_order_date_quarter"
        }
    ]
}
```

### Comparing to 3 Months Ago

```json
{
    "additionalMetrics": [
        {
            "baseMetricId": "orders_total_revenue",
            "generationType": "periodOverPeriod",
            "granularity": "MONTH",
            "periodOffset": 3,
            "timeDimensionId": "orders_order_date_month"
        }
    ]
}
```

## Important Notes

- The time dimension in `dimensions` must match the grain referenced by `timeDimensionId`. For year-over-year, use `_year` suffix; for month-over-month, use `_month`.
- Countries/categories that only exist in one period will show null for the comparison column; this is expected behavior.
- PoP metrics must be listed in both `additionalMetrics` and `metrics` arrays.
- A PoP comparison of a semi-additive or level of detail metric returns an error. These metrics set `semi_additive` or `level_of_detail` in the model YAML.
