import {
    ApiConnectorType,
    DimensionType,
    FilterOperator,
} from '@lightdash/common';
import {
    buildLiveExploreDefinitions,
    column,
    defineLiveCatalogModel,
    type LiveCatalog,
    type LiveCatalogColumn,
    type LiveDefaultModel,
    type LiveModel,
    type LiveModelDimension,
} from '../../sdk';
import {
    STATSIG_EVENTS_MAX_DAYS,
    STATSIG_MAX_QUERY_ROWS,
    STATSIG_METRIC_VALUES_MAX_DAYS,
} from './api';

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

const ROWS = STATSIG_MAX_QUERY_ROWS.toLocaleString('en-US');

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

/** Metric fields every Pulse result shares, with labels for the two sides it compares. */
const resultMetricDimensions = ({
    test,
    control,
}: {
    test: string;
    control: string;
}): LiveModelDimension[] => [
    {
        column: 'metric_id',
        label: 'Metric ID',
        description: "This is Statsig's ID of the metric, its name and type.",
    },
    {
        column: 'metric_name',
        label: 'Metric',
        description: 'This is the name of the metric.',
    },
    {
        column: 'directionality',
        label: 'Desired direction',
        description:
            'This is the direction the metric should move: increase or decrease.',
    },
    {
        column: 'result_error',
        label: 'Result error',
        description:
            'This says why Statsig has no numbers for the metric, such as no_data. It is empty when there are numbers.',
    },
    {
        column: 'test_mean',
        label: `${test} mean`,
        description: `This is the metric's mean among ${test.toLowerCase()} units.`,
    },
    {
        column: 'control_mean',
        label: `${control} mean`,
        description: `This is the metric's mean among ${control.toLowerCase()} units.`,
    },
    {
        column: 'test_units',
        label: `${test} units`,
        description: `This is the number of ${test.toLowerCase()} units.`,
    },
    {
        column: 'control_units',
        label: `${control} units`,
        description: `This is the number of ${control.toLowerCase()} units.`,
    },
    {
        column: 'absolute_change',
        label: 'Absolute change',
        description: `This is the ${test.toLowerCase()} mean minus the ${control.toLowerCase()} mean, in the metric's unit.`,
    },
    {
        column: 'percent_change',
        label: 'Percent change',
        description: `This is the change of ${test.toLowerCase()} units against ${control.toLowerCase()} units, in percent.`,
    },
    {
        column: 'confidence_interval_lower',
        label: 'Confidence interval lower',
        description:
            "This is the lower bound of the absolute change's confidence interval.",
    },
    {
        column: 'confidence_interval_upper',
        label: 'Confidence interval upper',
        description:
            "This is the upper bound of the absolute change's confidence interval.",
    },
    {
        column: 'percent_confidence_interval_lower',
        label: 'Percent confidence interval lower',
        description:
            "This is the lower bound of the percent change's confidence interval, in percent.",
    },
    {
        column: 'percent_confidence_interval_upper',
        label: 'Percent confidence interval upper',
        description:
            "This is the upper bound of the percent change's confidence interval, in percent.",
    },
    {
        column: 'p_value',
        label: 'P-value',
        description: 'This is the p-value of the change.',
    },
];

export const STATSIG_CATALOG: LiveCatalog = {
    kind: 'reports',
    tables: [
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
    ],
};

/**
 * Statsig's experiments, one row for each. List fields such as Tags and
 * Primary metrics are joined with commas.
 */
const STATSIG_EXPERIMENTS_MODEL: LiveDefaultModel = {
    name: 'experiments',
    table: 'experiments',
    label: 'Experiments',
    description:
        'This explore lists the experiments of one Statsig project, one row for each experiment. Dates are in UTC.',
    aiHint: `Statsig lists the experiments live, one row for each. A query reads at most ${ROWS} experiments. There are no metrics: count experiments by aggregating rows. Experiment ID and Status filters are sent to Statsig; Status takes one value. To read an experiment's results, use Experiment results with its Experiment ID.`,
    dimensions: [
        {
            column: 'id',
            label: 'Experiment ID',
            description:
                "This is the experiment's ID, its name in lowercase with underscores. Experiment results and Experiment exposures are filtered by it.",
        },
        {
            column: 'name',
            label: 'Name',
            description: "This is the experiment's display name.",
        },
        {
            column: 'status',
            label: 'Status',
            description:
                'This is the status of the experiment: setup, active, decision_made, abandoned, archived, experiment_stopped or assignment_stopped.',
            aiHint: 'A running experiment is active. Filter with one status.',
        },
        {
            column: 'id_type',
            label: 'ID type',
            description:
                'This is the unit the experiment randomizes, such as userID or stableID.',
        },
        {
            column: 'hypothesis',
            label: 'Hypothesis',
            description: 'This is the statement the experiment tests.',
        },
        {
            column: 'description',
            label: 'Description',
            description: 'This is the description of the experiment.',
        },
        {
            column: 'team',
            label: 'Team',
            description:
                'This is the team that owns the experiment, on Enterprise plans.',
        },
        {
            column: 'tags',
            label: 'Tags',
            description: "These are the experiment's tags, joined with commas.",
        },
        {
            column: 'creator_name',
            label: 'Creator',
            description: 'This is the name of the person who created it.',
        },
        {
            column: 'created_date',
            label: 'Created',
            description: 'This is the day the experiment was created, in UTC.',
        },
        {
            column: 'last_modified_date',
            label: 'Last modified',
            description:
                'This is the day the experiment was last changed, in UTC.',
        },
        {
            column: 'start_date',
            label: 'Started',
            description:
                'This is the day the experiment started, in UTC. It is empty before it starts.',
        },
        {
            column: 'end_date',
            label: 'Ended',
            description:
                'This is the day the experiment ended, in UTC. It is empty while it runs.',
        },
        {
            column: 'control_group_id',
            label: 'Control group ID',
            description: "This is the ID of the experiment's control group.",
        },
        {
            column: 'targeting_gate_id',
            label: 'Targeting gate ID',
            description:
                'This is the ID of the feature gate a unit must pass to join the experiment.',
        },
        {
            column: 'primary_metrics',
            label: 'Primary metrics',
            description:
                "These are the names of the experiment's primary metrics, joined with commas.",
        },
        {
            column: 'health_check_status',
            label: 'Health check status',
            description:
                "This is the overall result of Statsig's health checks: PASSED, FAILED, WAITING, WARNING or NOT_APPLIED.",
        },
        {
            column: 'is_stale',
            label: 'Stale',
            description:
                'This says whether Statsig considers the experiment stale, for example in progress and not changed in 30 days.',
        },
        {
            column: 'url',
            label: 'URL',
            description: 'This is the link to the experiment in Statsig.',
        },
        {
            column: 'allocation',
            label: 'Allocation',
            description:
                'This is the percent of its layer that the experiment is allocated.',
        },
        {
            column: 'duration',
            label: 'Planned duration',
            description:
                'This is the planned length of the experiment in days. It is empty when the experiment ends at a target number of exposures.',
        },
        {
            column: 'target_exposures',
            label: 'Target exposures',
            description:
                'This is the number of exposures that ends the experiment, when it has one.',
        },
    ],
    metrics: [],
};

/**
 * Pulse results of one experiment, computed by Statsig: one row for each
 * test group and metric, each compared with the control group.
 */
const STATSIG_EXPERIMENT_RESULTS_MODEL: LiveDefaultModel = {
    name: 'experiment_results',
    table: 'experiment_results',
    label: 'Experiment results',
    description:
        "This explore reads Statsig's Pulse results for one experiment: one row for each test group and metric, compared with the control group. Statsig computes every number.",
    aiHint: 'Filter Experiment ID with one experiment; the query needs it. Without a Results date filter, the results cover the whole experiment; filter Results date with one day for that day. There are no metrics: the numbers are dimensions, one value for each test group and metric, so never sum or average them across rows. Percent change and its confidence interval are in percent. Metric role says whether a metric is primary, secondary or other. A result error, such as no_data, says why a metric has no numbers.',
    dimensions: [
        {
            column: 'experiment_id',
            label: 'Experiment ID',
            description:
                "This is the experiment's ID. A query needs a filter on it with one experiment.",
            aiHint: 'Required: filter it with one experiment ID from the Experiments explore.',
        },
        {
            column: 'results_date',
            label: 'Results date',
            description:
                'This is the day of the results. Without a filter, the results cover the whole experiment.',
        },
        {
            column: 'test_group',
            label: 'Test group',
            description: 'This is the name of the test group.',
        },
        {
            column: 'test_group_id',
            label: 'Test group ID',
            description: 'This is the ID of the test group.',
        },
        {
            column: 'control_group',
            label: 'Control group',
            description:
                "This is the name of the experiment's control group, which each test group is compared with.",
        },
        {
            column: 'control_group_id',
            label: 'Control group ID',
            description: 'This is the ID of the control group.',
        },
        {
            column: 'metric_id',
            label: 'Metric ID',
            description:
                "This is Statsig's ID of the metric, its name and type.",
        },
        {
            column: 'metric_name',
            label: 'Metric',
            description: 'This is the name of the metric.',
        },
        {
            column: 'metric_role',
            label: 'Metric role',
            description:
                'This says how the experiment uses the metric: primary, secondary or other.',
        },
        {
            column: 'directionality',
            label: 'Desired direction',
            description:
                'This is the direction the metric should move: increase or decrease.',
        },
        {
            column: 'result_error',
            label: 'Result error',
            description:
                'This says why Statsig has no numbers for the metric, such as no_data. It is empty when there are numbers.',
        },
        {
            column: 'sprt_decision',
            label: 'Sequential test decision',
            description:
                'This is the decision of the sequential probability ratio test: alternative (significant), null or continue.',
        },
        {
            column: 'sprt_statsigness',
            label: 'Sequential test direction',
            description:
                "This says whether the sequential test's decision is positive, negative or neutral for the metric's desired direction.",
        },
        {
            column: 'test_mean',
            label: 'Test mean',
            description: "This is the metric's mean in the test group.",
        },
        {
            column: 'control_mean',
            label: 'Control mean',
            description: "This is the metric's mean in the control group.",
        },
        {
            column: 'test_units',
            label: 'Test units',
            description: 'This is the number of units in the test group.',
        },
        {
            column: 'control_units',
            label: 'Control units',
            description: 'This is the number of units in the control group.',
        },
        {
            column: 'absolute_change',
            label: 'Absolute change',
            description:
                "This is the test mean minus the control mean, in the metric's unit.",
        },
        {
            column: 'percent_change',
            label: 'Percent change',
            description:
                'This is the change of the test group against control, in percent.',
        },
        {
            column: 'confidence_interval_lower',
            label: 'Confidence interval lower',
            description:
                "This is the lower bound of the absolute change's confidence interval.",
        },
        {
            column: 'confidence_interval_upper',
            label: 'Confidence interval upper',
            description:
                "This is the upper bound of the absolute change's confidence interval.",
        },
        {
            column: 'percent_confidence_interval_lower',
            label: 'Percent confidence interval lower',
            description:
                "This is the lower bound of the percent change's confidence interval, in percent.",
        },
        {
            column: 'percent_confidence_interval_upper',
            label: 'Percent confidence interval upper',
            description:
                "This is the upper bound of the percent change's confidence interval, in percent.",
        },
        {
            column: 'p_value',
            label: 'P-value',
            description: 'This is the p-value of the change.',
        },
        {
            column: 'sequential_testing_p_value',
            label: 'Sequential testing p-value',
            description:
                'This is the p-value with sequential testing, when the experiment uses it.',
        },
        {
            column: 'chance_to_beat',
            label: 'Chance to beat control',
            description:
                'This is the probability that the test group beats control. Only Bayesian results have it.',
        },
        {
            column: 'expected_loss',
            label: 'Expected loss',
            description:
                'This is the expected loss of shipping the test group. Only Bayesian results have it.',
        },
        {
            column: 'relative_topline_impact',
            label: 'Relative topline impact',
            description:
                "This is the test group's effect on the metric's total across all units, in percent.",
        },
        {
            column: 'projected_relative_topline_impact',
            label: 'Projected relative topline impact',
            description:
                "This is the effect on the metric's total that Statsig projects if the test group ships to everyone, in percent.",
        },
    ],
    metrics: [],
};

/** Cumulative exposures of one experiment, one row per group per day. */
const STATSIG_EXPERIMENT_EXPOSURES_MODEL: LiveDefaultModel = {
    name: 'experiment_exposures',
    table: 'experiment_exposures',
    label: 'Experiment exposures',
    description:
        'This explore reads how many units each group of one Statsig experiment has had exposed, one row for each group and day. Dates are in UTC.',
    aiHint: 'Filter Experiment ID with one experiment; the query needs it. Exposures is cumulative up to the day, so the latest day holds the total; never sum it across days.',
    dimensions: [
        {
            column: 'experiment_id',
            label: 'Experiment ID',
            description:
                "This is the experiment's ID. A query needs a filter on it with one experiment.",
            aiHint: 'Required: filter it with one experiment ID from the Experiments explore.',
        },
        {
            column: 'group_id',
            label: 'Group ID',
            description: 'This is the ID of the experiment group.',
        },
        {
            column: 'group_name',
            label: 'Group',
            description: 'This is the name of the experiment group.',
        },
        {
            column: 'date',
            label: 'Date',
            description: 'This is the day, in UTC.',
        },
        {
            column: 'exposures',
            label: 'Exposures',
            description:
                'This is the number of units exposed to the group, from the start of the experiment up to the day.',
        },
    ],
    metrics: [],
};

/** Statsig's feature gates, one row for each. */
const STATSIG_GATES_MODEL: LiveDefaultModel = {
    name: 'gates',
    table: 'gates',
    label: 'Feature gates',
    description:
        "This explore lists the feature gates of one Statsig project, one row for each gate, with Statsig's own stale classification and recent check rate. Dates are in UTC.",
    aiHint: `Statsig lists the gates live, one row for each, archived gates left out. A query reads at most ${ROWS} gates. There are no metrics: count gates by aggregating rows. Type and Type reason filters are sent to Statsig and take one value each. To find gates to clean up, filter Type with STALE. Exposures past day and past 7 days are Statsig's counts, read 25 gates a call, so only select them when needed. To read a gate's rollout results, use Gate rule results with its Gate ID.`,
    dimensions: [
        {
            column: 'id',
            label: 'Gate ID',
            description:
                "This is the gate's ID, its name in lowercase with underscores.",
        },
        {
            column: 'name',
            label: 'Name',
            description: "This is the gate's display name.",
        },
        {
            column: 'description',
            label: 'Description',
            description: 'This is the description of the gate.',
        },
        {
            column: 'status',
            label: 'Status',
            description:
                'This is the status of the gate: In Progress, Launched or Disabled.',
        },
        {
            column: 'type',
            label: 'Type',
            description:
                'This is the type Statsig gives the gate: TEMPORARY, PERMANENT, STALE or TEMPLATE.',
        },
        {
            column: 'type_reason',
            label: 'Type reason',
            description:
                'This says why Statsig calls the gate stale, such as STALE_PROBABLY_LAUNCHED or STALE_NO_RULES, or NONE.',
        },
        {
            column: 'id_type',
            label: 'ID type',
            description:
                'This is the unit the gate checks, such as userID or stableID.',
        },
        {
            column: 'owner_name',
            label: 'Owner',
            description: 'This is the name of the owner of the gate.',
        },
        {
            column: 'creator_name',
            label: 'Creator',
            description: 'This is the name of the person who created it.',
        },
        {
            column: 'team',
            label: 'Team',
            description: 'This is the team that owns the gate.',
        },
        {
            column: 'tags',
            label: 'Tags',
            description: "These are the gate's tags, joined with commas.",
        },
        {
            column: 'is_enabled',
            label: 'Enabled',
            description: 'This says whether the gate is turned on.',
        },
        {
            column: 'created_date',
            label: 'Created',
            description: 'This is the day the gate was created, in UTC.',
        },
        {
            column: 'last_modified_date',
            label: 'Last modified',
            description: 'This is the day the gate was last changed, in UTC.',
        },
        {
            column: 'url',
            label: 'URL',
            description: 'This is the link to the gate in Statsig.',
        },
        {
            column: 'checks_per_hour',
            label: 'Checks per hour',
            description:
                'This is how many times an hour the gate was checked recently, as Statsig samples it.',
        },
        {
            column: 'exposures_past_day',
            label: 'Exposures past day',
            description:
                'This is how many exposures Statsig counted for the gate in the past day.',
            aiHint: 'Reading it takes one more call for each 25 gates.',
        },
        {
            column: 'exposures_past_7_days',
            label: 'Exposures past 7 days',
            description:
                'This is how many exposures Statsig counted for the gate in the past 7 days.',
            aiHint: 'Reading it takes one more call for each 25 gates.',
        },
    ],
    metrics: [],
};

/** One population value per metric, unit type and day. */
const STATSIG_METRIC_VALUES_MODEL: LiveDefaultModel = {
    name: 'metric_values',
    table: 'metric_values',
    label: 'Metric values',
    description:
        "This explore reads the daily values Statsig computes for the project's metrics: one value for each metric, unit type and day, across all units. Dates are in UTC.",
    aiHint: `Statsig returns metric values one day a call, so a query reads at most ${STATSIG_METRIC_VALUES_MAX_DAYS} days. Without a Date filter, the query reads the last 7 full days. Filter Metric with one metric name to read fewer rows. There is no breakdown by user, account, country or platform. There are no metrics: Value is already the day's total, so do not sum it across unit types.`,
    dimensions: [
        {
            column: 'date',
            label: 'Date',
            description: 'This is the day of the value, in UTC.',
            aiHint: `Without a Date filter, the query reads the last 7 full days. A range takes at most ${STATSIG_METRIC_VALUES_MAX_DAYS} days.`,
        },
        {
            column: 'metric_name',
            label: 'Metric',
            description: 'This is the name of the metric, such as dau.',
        },
        {
            column: 'metric_type',
            label: 'Metric type',
            description:
                'This is the type of the metric, such as user, event_count or sum.',
        },
        {
            column: 'display_name',
            label: 'Display name',
            description: 'This is the name Statsig shows for the metric.',
        },
        {
            column: 'unit_type',
            label: 'Unit type',
            description:
                'This is the unit the value counts, such as userID, stableID or overall.',
        },
        {
            column: 'value',
            label: 'Value',
            description: "This is the metric's value for the day.",
        },
        {
            column: 'numerator',
            label: 'Numerator',
            description:
                "This is the numerator of a ratio metric's value, when it has one.",
        },
        {
            column: 'denominator',
            label: 'Denominator',
            description:
                "This is the denominator of a ratio metric's value, when it has one.",
        },
        {
            column: 'input_rows',
            label: 'Input rows',
            description:
                'This is how many rows Statsig computed the value from.',
        },
    ],
    metrics: [],
};

/**
 * One metric's Pulse result for one test group of one experiment, broken
 * down by Statsig's own dimensions, such as country or platform.
 */
const STATSIG_EXPERIMENT_DIMENSION_RESULTS_MODEL: LiveDefaultModel = {
    name: 'experiment_dimension_results',
    table: 'experiment_dimension_results',
    label: 'Experiment results by dimension',
    description:
        "This explore reads one metric's Pulse result for one test group of one Statsig experiment, broken down by the dimensions Statsig computes, such as country or platform. Statsig computes every number.",
    aiHint: 'Filter Experiment ID, Metric ID and Test group ID with one value each; the query needs all three. Experiment results lists the metric IDs (name::type) and test group IDs. Each row is one dimension value, compared with the control group. The row whose dimension is !statsig_topline is the result across all units. There are no metrics: never sum or average the numbers across rows. Statsig only computes dimensions an experiment is set up for; without them, only the topline row comes back.',
    dimensions: [
        {
            column: 'experiment_id',
            label: 'Experiment ID',
            description:
                "This is the experiment's ID. A query needs a filter on it with one experiment.",
            aiHint: 'Required: filter it with one experiment ID from the Experiments explore.',
        },
        {
            column: 'results_date',
            label: 'Results date',
            description:
                'This is the day of the results. Without a filter, the results cover the whole experiment.',
        },
        {
            column: 'test_group',
            label: 'Test group',
            description: 'This is the name of the test group.',
        },
        {
            column: 'test_group_id',
            label: 'Test group ID',
            description:
                'This is the ID of the test group. A query needs a filter on it with one test group.',
            aiHint: 'Required: filter it with one test group ID from Experiment results.',
        },
        {
            column: 'control_group',
            label: 'Control group',
            description: "This is the name of the experiment's control group.",
        },
        {
            column: 'control_group_id',
            label: 'Control group ID',
            description: 'This is the ID of the control group.',
        },
        {
            column: 'dimension',
            label: 'Dimension',
            description:
                'This is the dimension Statsig breaks the result down by, such as country. !statsig_topline marks the result across all units.',
        },
        {
            column: 'dimension_value',
            label: 'Dimension value',
            description:
                'This is the value of the dimension, such as US for country.',
        },
        ...resultMetricDimensions({ test: 'Test', control: 'Control' }).map(
            (field) =>
                field.column === 'metric_id'
                    ? {
                          ...field,
                          description:
                              "This is Statsig's ID of the metric, its name and type like dau::user. A query needs a filter on it with one metric.",
                          aiHint: 'Required: filter it with one metric ID from Experiment results.',
                      }
                    : field,
        ),
    ],
    metrics: [],
};

/**
 * Pulse results of a feature gate's rules: units that pass each rule
 * against units that fail it, on the gate's monitoring metrics.
 */
const STATSIG_GATE_RULE_RESULTS_MODEL: LiveDefaultModel = {
    name: 'gate_rule_results',
    table: 'gate_rule_results',
    label: 'Gate rule results',
    description:
        "This explore reads Statsig's Pulse results for the rules of one feature gate: for each rule and monitoring metric, units that pass the rule compared with units that fail it. Statsig computes every number.",
    aiHint: 'Filter Gate ID with one gate; the query needs it. Each rule of the gate takes one call; filter Rule ID with one rule to read just that one. Pass is units the rule lets through, Fail is units it holds back, so a rule at 100% pass has no Fail side and often no results. There are no metrics: never sum or average the numbers across rows.',
    dimensions: [
        {
            column: 'gate_id',
            label: 'Gate ID',
            description:
                "This is the gate's ID. A query needs a filter on it with one gate.",
            aiHint: 'Required: filter it with one gate ID from the Feature gates explore.',
        },
        {
            column: 'rule_id',
            label: 'Rule ID',
            description: 'This is the ID of the rule.',
        },
        {
            column: 'rule_name',
            label: 'Rule',
            description: 'This is the name of the rule.',
        },
        {
            column: 'pass_percentage',
            label: 'Pass percentage',
            description:
                'This is the percent of matching units the rule lets through.',
        },
        {
            column: 'results_date',
            label: 'Results date',
            description: 'This is the day of the results.',
        },
        ...resultMetricDimensions({ test: 'Pass', control: 'Fail' }),
    ],
    metrics: [],
};

/** Raw custom events from Statsig's Logs Explorer, one row for each. */
const STATSIG_RECENT_EVENTS_MODEL: LiveDefaultModel = {
    name: 'recent_events',
    table: 'recent_events',
    label: 'Recent events',
    description: `This explore reads the custom events Statsig received over a window of at most ${STATSIG_EVENTS_MAX_DAYS} days, one row for each event, newest first. Timestamps are in UTC.`,
    aiHint: `Statsig's Logs Explorer reads a window of at most ${STATSIG_EVENTS_MAX_DAYS} days; without a Timestamp filter, the query reads today and yesterday in UTC. A query reads at most ${ROWS} events, so this is for recent activity, not history or totals. Filter Event name with one name to read only that event. There are no metrics: count events by aggregating rows. Value is the text the event was logged with.`,
    dimensions: [
        {
            column: 'timestamp',
            label: 'Timestamp',
            description: 'This is when Statsig received the event, in UTC.',
            aiHint: `Without a filter, the query reads today and yesterday. A range takes at most ${STATSIG_EVENTS_MAX_DAYS} days.`,
        },
        {
            column: 'event_name',
            label: 'Event name',
            description: 'This is the name the event was logged with.',
        },
        {
            column: 'user_id',
            label: 'User ID',
            description: 'This is the user ID the event was logged for.',
        },
        {
            column: 'value',
            label: 'Value',
            description:
                'This is the value the event was logged with, as text.',
        },
        {
            column: 'sdk_type',
            label: 'SDK',
            description: 'This is the SDK that sent the event.',
        },
        {
            column: 'sdk_version',
            label: 'SDK version',
            description: 'This is the version of the SDK that sent the event.',
        },
    ],
    metrics: [],
};

export const STATSIG_MODELS = [
    STATSIG_EXPERIMENTS_MODEL,
    STATSIG_EXPERIMENT_RESULTS_MODEL,
    STATSIG_EXPERIMENT_EXPOSURES_MODEL,
    STATSIG_GATES_MODEL,
    STATSIG_METRIC_VALUES_MODEL,
    STATSIG_EXPERIMENT_DIMENSION_RESULTS_MODEL,
    STATSIG_GATE_RULE_RESULTS_MODEL,
    STATSIG_RECENT_EVENTS_MODEL,
] as const;

export const [
    STATSIG_EXPERIMENTS_EXPLORE,
    STATSIG_EXPERIMENT_RESULTS_EXPLORE,
    STATSIG_EXPERIMENT_EXPOSURES_EXPLORE,
    STATSIG_GATES_EXPLORE,
    STATSIG_METRIC_VALUES_EXPLORE,
    STATSIG_EXPERIMENT_DIMENSION_RESULTS_EXPLORE,
    STATSIG_GATE_RULE_RESULTS_EXPLORE,
    STATSIG_RECENT_EVENTS_EXPLORE,
] = buildLiveExploreDefinitions(STATSIG_CATALOG, STATSIG_MODELS);

export const STATSIG_EXPLORES = [
    STATSIG_EXPERIMENTS_EXPLORE,
    STATSIG_EXPERIMENT_RESULTS_EXPLORE,
    STATSIG_EXPERIMENT_EXPOSURES_EXPLORE,
    STATSIG_GATES_EXPLORE,
    STATSIG_METRIC_VALUES_EXPLORE,
    STATSIG_EXPERIMENT_DIMENSION_RESULTS_EXPLORE,
    STATSIG_GATE_RULE_RESULTS_EXPLORE,
    STATSIG_RECENT_EVENTS_EXPLORE,
] as const;

export const statsigModel: LiveModel<ApiConnectorType.STATSIG> =
    defineLiveCatalogModel({
        catalog: STATSIG_CATALOG,
        models: STATSIG_MODELS,
    });
