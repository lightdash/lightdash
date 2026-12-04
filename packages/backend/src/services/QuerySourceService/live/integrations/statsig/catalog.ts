import {
    ApiConnectorType,
    DimensionType,
    FilterOperator,
} from '@lightdash/common';
import {
    column,
    defineLiveCatalog,
    type LiveCatalogColumn,
    type LiveCatalogTable,
} from '../../sdk';

// Statsig's list filters each take one value; the experiment ID filter of
// Experiments takes a list, sent as Statsig's comma-separated ids
export const STATSIG_VALUE_FILTERS = [FilterOperator.EQUALS];

/** Metric values are read one day a call over a closed range of days. */
export const STATSIG_DATE_FILTERS = [
    FilterOperator.IN_THE_PAST,
    FilterOperator.IN_THE_CURRENT,
    FilterOperator.IN_BETWEEN,
    FilterOperator.EQUALS,
];

/** Metric columns every Pulse result shares. */
const resultMetricColumns = (
    metricIdFilters: FilterOperator[] = [],
): LiveCatalogColumn[] => [
    column({
        vendorKey: 'metric_id',
        type: DimensionType.STRING,
        filterOperators: metricIdFilters,
    }),
    column({
        vendorKey: 'metric_name',
        type: DimensionType.STRING,
        filterOperators: [],
    }),
    column({
        vendorKey: 'directionality',
        type: DimensionType.STRING,
        filterOperators: [],
    }),
    column({
        vendorKey: 'result_error',
        type: DimensionType.STRING,
        filterOperators: [],
    }),
    column({
        vendorKey: 'test_mean',
        type: DimensionType.NUMBER,
        filterOperators: [],
    }),
    column({
        vendorKey: 'control_mean',
        type: DimensionType.NUMBER,
        filterOperators: [],
    }),
    column({
        vendorKey: 'test_units',
        type: DimensionType.NUMBER,
        filterOperators: [],
    }),
    column({
        vendorKey: 'control_units',
        type: DimensionType.NUMBER,
        filterOperators: [],
    }),
    column({
        vendorKey: 'absolute_change',
        type: DimensionType.NUMBER,
        filterOperators: [],
    }),
    column({
        vendorKey: 'percent_change',
        type: DimensionType.NUMBER,
        filterOperators: [],
    }),
    column({
        vendorKey: 'confidence_interval_lower',
        type: DimensionType.NUMBER,
        filterOperators: [],
    }),
    column({
        vendorKey: 'confidence_interval_upper',
        type: DimensionType.NUMBER,
        filterOperators: [],
    }),
    column({
        vendorKey: 'percent_confidence_interval_lower',
        type: DimensionType.NUMBER,
        filterOperators: [],
    }),
    column({
        vendorKey: 'percent_confidence_interval_upper',
        type: DimensionType.NUMBER,
        filterOperators: [],
    }),
    column({
        vendorKey: 'p_value',
        type: DimensionType.NUMBER,
        filterOperators: [],
    }),
];

export const STATSIG_TABLES: LiveCatalogTable[] = [
    {
        name: 'experiments',
        maxDimensions: null,
        maxMetrics: null,
        dateRange: null,
        incompatible: [],
        columns: [
            column({
                vendorKey: 'id',
                type: DimensionType.STRING,
                filterOperators: STATSIG_VALUE_FILTERS,
            }),
            column({
                vendorKey: 'name',
                type: DimensionType.STRING,
                filterOperators: [],
            }),
            column({
                vendorKey: 'status',
                type: DimensionType.STRING,
                filterOperators: STATSIG_VALUE_FILTERS,
            }),
            column({
                vendorKey: 'id_type',
                type: DimensionType.STRING,
                filterOperators: [],
            }),
            column({
                vendorKey: 'hypothesis',
                type: DimensionType.STRING,
                filterOperators: [],
            }),
            column({
                vendorKey: 'description',
                type: DimensionType.STRING,
                filterOperators: [],
            }),
            column({
                vendorKey: 'team',
                type: DimensionType.STRING,
                filterOperators: [],
            }),
            column({
                vendorKey: 'tags',
                type: DimensionType.STRING,
                filterOperators: [],
            }),
            column({
                vendorKey: 'creator_name',
                type: DimensionType.STRING,
                filterOperators: [],
            }),
            column({
                vendorKey: 'created_date',
                type: DimensionType.DATE,
                filterOperators: [],
            }),
            column({
                vendorKey: 'last_modified_date',
                type: DimensionType.DATE,
                filterOperators: [],
            }),
            column({
                vendorKey: 'start_date',
                type: DimensionType.DATE,
                filterOperators: [],
            }),
            column({
                vendorKey: 'end_date',
                type: DimensionType.DATE,
                filterOperators: [],
            }),
            column({
                vendorKey: 'control_group_id',
                type: DimensionType.STRING,
                filterOperators: [],
            }),
            column({
                vendorKey: 'targeting_gate_id',
                type: DimensionType.STRING,
                filterOperators: [],
            }),
            column({
                vendorKey: 'primary_metrics',
                type: DimensionType.STRING,
                filterOperators: [],
            }),
            column({
                vendorKey: 'health_check_status',
                type: DimensionType.STRING,
                filterOperators: [],
            }),
            column({
                vendorKey: 'is_stale',
                type: DimensionType.BOOLEAN,
                filterOperators: [],
            }),
            column({
                vendorKey: 'url',
                type: DimensionType.STRING,
                filterOperators: [],
            }),
            column({
                vendorKey: 'allocation',
                type: DimensionType.NUMBER,
                filterOperators: [],
            }),
            column({
                vendorKey: 'duration',
                type: DimensionType.NUMBER,
                filterOperators: [],
            }),
            column({
                vendorKey: 'target_exposures',
                type: DimensionType.NUMBER,
                filterOperators: [],
            }),
        ],
    },
    {
        name: 'experiment_results',
        maxDimensions: null,
        maxMetrics: null,
        dateRange: null,
        incompatible: [],
        columns: [
            column({
                vendorKey: 'experiment_id',
                type: DimensionType.STRING,
                filterOperators: STATSIG_VALUE_FILTERS,
            }),
            column({
                vendorKey: 'results_date',
                type: DimensionType.DATE,
                filterOperators: [FilterOperator.EQUALS],
            }),
            column({
                vendorKey: 'test_group',
                type: DimensionType.STRING,
                filterOperators: [],
            }),
            column({
                vendorKey: 'test_group_id',
                type: DimensionType.STRING,
                filterOperators: [],
            }),
            column({
                vendorKey: 'control_group',
                type: DimensionType.STRING,
                filterOperators: [],
            }),
            column({
                vendorKey: 'control_group_id',
                type: DimensionType.STRING,
                filterOperators: [],
            }),
            column({
                vendorKey: 'metric_id',
                type: DimensionType.STRING,
                filterOperators: [],
            }),
            column({
                vendorKey: 'metric_name',
                type: DimensionType.STRING,
                filterOperators: [],
            }),
            column({
                vendorKey: 'metric_role',
                type: DimensionType.STRING,
                filterOperators: [],
            }),
            column({
                vendorKey: 'directionality',
                type: DimensionType.STRING,
                filterOperators: [],
            }),
            column({
                vendorKey: 'result_error',
                type: DimensionType.STRING,
                filterOperators: [],
            }),
            column({
                vendorKey: 'sprt_decision',
                type: DimensionType.STRING,
                filterOperators: [],
            }),
            column({
                vendorKey: 'sprt_statsigness',
                type: DimensionType.STRING,
                filterOperators: [],
            }),
            column({
                vendorKey: 'test_mean',
                type: DimensionType.NUMBER,
                filterOperators: [],
            }),
            column({
                vendorKey: 'control_mean',
                type: DimensionType.NUMBER,
                filterOperators: [],
            }),
            column({
                vendorKey: 'test_units',
                type: DimensionType.NUMBER,
                filterOperators: [],
            }),
            column({
                vendorKey: 'control_units',
                type: DimensionType.NUMBER,
                filterOperators: [],
            }),
            column({
                vendorKey: 'absolute_change',
                type: DimensionType.NUMBER,
                filterOperators: [],
            }),
            column({
                vendorKey: 'percent_change',
                type: DimensionType.NUMBER,
                filterOperators: [],
            }),
            column({
                vendorKey: 'confidence_interval_lower',
                type: DimensionType.NUMBER,
                filterOperators: [],
            }),
            column({
                vendorKey: 'confidence_interval_upper',
                type: DimensionType.NUMBER,
                filterOperators: [],
            }),
            column({
                vendorKey: 'percent_confidence_interval_lower',
                type: DimensionType.NUMBER,
                filterOperators: [],
            }),
            column({
                vendorKey: 'percent_confidence_interval_upper',
                type: DimensionType.NUMBER,
                filterOperators: [],
            }),
            column({
                vendorKey: 'p_value',
                type: DimensionType.NUMBER,
                filterOperators: [],
            }),
            column({
                vendorKey: 'sequential_testing_p_value',
                type: DimensionType.NUMBER,
                filterOperators: [],
            }),
            column({
                vendorKey: 'chance_to_beat',
                type: DimensionType.NUMBER,
                filterOperators: [],
            }),
            column({
                vendorKey: 'expected_loss',
                type: DimensionType.NUMBER,
                filterOperators: [],
            }),
            column({
                vendorKey: 'relative_topline_impact',
                type: DimensionType.NUMBER,
                filterOperators: [],
            }),
            column({
                vendorKey: 'projected_relative_topline_impact',
                type: DimensionType.NUMBER,
                filterOperators: [],
            }),
        ],
    },
    {
        name: 'experiment_exposures',
        maxDimensions: null,
        maxMetrics: null,
        dateRange: null,
        incompatible: [],
        columns: [
            column({
                vendorKey: 'experiment_id',
                type: DimensionType.STRING,
                filterOperators: STATSIG_VALUE_FILTERS,
            }),
            column({
                vendorKey: 'group_id',
                type: DimensionType.STRING,
                filterOperators: [],
            }),
            column({
                vendorKey: 'group_name',
                type: DimensionType.STRING,
                filterOperators: [],
            }),
            column({
                vendorKey: 'date',
                type: DimensionType.DATE,
                filterOperators: [],
            }),
            column({
                vendorKey: 'exposures',
                type: DimensionType.NUMBER,
                filterOperators: [],
            }),
        ],
    },
    {
        name: 'gates',
        maxDimensions: null,
        maxMetrics: null,
        dateRange: null,
        incompatible: [],
        columns: [
            column({
                vendorKey: 'id',
                type: DimensionType.STRING,
                filterOperators: [],
            }),
            column({
                vendorKey: 'name',
                type: DimensionType.STRING,
                filterOperators: [],
            }),
            column({
                vendorKey: 'description',
                type: DimensionType.STRING,
                filterOperators: [],
            }),
            column({
                vendorKey: 'status',
                type: DimensionType.STRING,
                filterOperators: [],
            }),
            column({
                vendorKey: 'type',
                type: DimensionType.STRING,
                filterOperators: STATSIG_VALUE_FILTERS,
            }),
            column({
                vendorKey: 'type_reason',
                type: DimensionType.STRING,
                filterOperators: STATSIG_VALUE_FILTERS,
            }),
            column({
                vendorKey: 'id_type',
                type: DimensionType.STRING,
                filterOperators: [],
            }),
            column({
                vendorKey: 'owner_name',
                type: DimensionType.STRING,
                filterOperators: [],
            }),
            column({
                vendorKey: 'creator_name',
                type: DimensionType.STRING,
                filterOperators: [],
            }),
            column({
                vendorKey: 'team',
                type: DimensionType.STRING,
                filterOperators: [],
            }),
            column({
                vendorKey: 'tags',
                type: DimensionType.STRING,
                filterOperators: [],
            }),
            column({
                vendorKey: 'is_enabled',
                type: DimensionType.BOOLEAN,
                filterOperators: [],
            }),
            column({
                vendorKey: 'created_date',
                type: DimensionType.DATE,
                filterOperators: [],
            }),
            column({
                vendorKey: 'last_modified_date',
                type: DimensionType.DATE,
                filterOperators: [],
            }),
            column({
                vendorKey: 'url',
                type: DimensionType.STRING,
                filterOperators: [],
            }),
            column({
                vendorKey: 'checks_per_hour',
                type: DimensionType.NUMBER,
                filterOperators: [],
            }),
            column({
                vendorKey: 'exposures_past_day',
                type: DimensionType.NUMBER,
                filterOperators: [],
            }),
            column({
                vendorKey: 'exposures_past_7_days',
                type: DimensionType.NUMBER,
                filterOperators: [],
            }),
        ],
    },
    {
        name: 'metric_values',
        maxDimensions: null,
        maxMetrics: null,
        dateRange: { column: 'date', defaultDays: 7 },
        incompatible: [],
        columns: [
            column({
                vendorKey: 'date',
                type: DimensionType.DATE,
                filterOperators: STATSIG_DATE_FILTERS,
            }),
            column({
                vendorKey: 'metric_name',
                type: DimensionType.STRING,
                filterOperators: STATSIG_VALUE_FILTERS,
            }),
            column({
                vendorKey: 'metric_type',
                type: DimensionType.STRING,
                filterOperators: STATSIG_VALUE_FILTERS,
            }),
            column({
                vendorKey: 'display_name',
                type: DimensionType.STRING,
                filterOperators: [],
            }),
            column({
                vendorKey: 'unit_type',
                type: DimensionType.STRING,
                filterOperators: [],
            }),
            column({
                vendorKey: 'value',
                type: DimensionType.NUMBER,
                filterOperators: [],
            }),
            column({
                vendorKey: 'numerator',
                type: DimensionType.NUMBER,
                filterOperators: [],
            }),
            column({
                vendorKey: 'denominator',
                type: DimensionType.NUMBER,
                filterOperators: [],
            }),
            column({
                vendorKey: 'input_rows',
                type: DimensionType.NUMBER,
                filterOperators: [],
            }),
        ],
    },
    {
        name: 'experiment_dimension_results',
        maxDimensions: null,
        maxMetrics: null,
        dateRange: null,
        incompatible: [],
        columns: [
            column({
                vendorKey: 'experiment_id',
                type: DimensionType.STRING,
                filterOperators: STATSIG_VALUE_FILTERS,
            }),
            column({
                vendorKey: 'results_date',
                type: DimensionType.DATE,
                filterOperators: [FilterOperator.EQUALS],
            }),
            column({
                vendorKey: 'test_group',
                type: DimensionType.STRING,
                filterOperators: [],
            }),
            column({
                vendorKey: 'test_group_id',
                type: DimensionType.STRING,
                filterOperators: STATSIG_VALUE_FILTERS,
            }),
            column({
                vendorKey: 'control_group',
                type: DimensionType.STRING,
                filterOperators: [],
            }),
            column({
                vendorKey: 'control_group_id',
                type: DimensionType.STRING,
                filterOperators: [],
            }),
            column({
                vendorKey: 'dimension',
                type: DimensionType.STRING,
                filterOperators: [],
            }),
            column({
                vendorKey: 'dimension_value',
                type: DimensionType.STRING,
                filterOperators: [],
            }),
            ...resultMetricColumns(STATSIG_VALUE_FILTERS),
        ],
    },
    {
        name: 'gate_rule_results',
        maxDimensions: null,
        maxMetrics: null,
        dateRange: null,
        incompatible: [],
        columns: [
            column({
                vendorKey: 'gate_id',
                type: DimensionType.STRING,
                filterOperators: STATSIG_VALUE_FILTERS,
            }),
            column({
                vendorKey: 'rule_id',
                type: DimensionType.STRING,
                filterOperators: STATSIG_VALUE_FILTERS,
            }),
            column({
                vendorKey: 'rule_name',
                type: DimensionType.STRING,
                filterOperators: [],
            }),
            column({
                vendorKey: 'pass_percentage',
                type: DimensionType.NUMBER,
                filterOperators: [],
            }),
            column({
                vendorKey: 'results_date',
                type: DimensionType.DATE,
                filterOperators: [],
            }),
            ...resultMetricColumns(),
        ],
    },
    {
        name: 'recent_events',
        maxDimensions: null,
        maxMetrics: null,
        dateRange: { column: 'timestamp', defaultDays: 2 },
        incompatible: [],
        columns: [
            column({
                vendorKey: 'timestamp',
                type: DimensionType.TIMESTAMP,
                filterOperators: STATSIG_DATE_FILTERS,
            }),
            column({
                vendorKey: 'event_name',
                type: DimensionType.STRING,
                filterOperators: STATSIG_VALUE_FILTERS,
            }),
            column({
                vendorKey: 'user_id',
                type: DimensionType.STRING,
                filterOperators: [],
            }),
            column({
                vendorKey: 'value',
                type: DimensionType.STRING,
                filterOperators: [],
            }),
            column({
                vendorKey: 'sdk_type',
                type: DimensionType.STRING,
                filterOperators: [],
            }),
            column({
                vendorKey: 'sdk_version',
                type: DimensionType.STRING,
                filterOperators: [],
            }),
        ],
    },
];

export const statsigCatalog = defineLiveCatalog<ApiConnectorType.STATSIG>({
    kind: 'reports',
    tables: STATSIG_TABLES,
});
