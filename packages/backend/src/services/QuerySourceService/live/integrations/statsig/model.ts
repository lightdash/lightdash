import {
    ApiConnectorType,
    DimensionType,
    FilterOperator,
} from '@lightdash/common';
import {
    dimension,
    type LiveExploreDefinition,
    type LiveModel,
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

/**
 * Statsig's experiments, one row for each. List fields such as Tags and
 * Primary metrics are joined with commas.
 */
export const STATSIG_EXPERIMENTS_EXPLORE: LiveExploreDefinition = {
    name: 'experiments',
    label: 'Experiments',
    description:
        'This explore lists the experiments of one Statsig project, one row for each experiment. Dates are in UTC.',
    aiHint: `Statsig lists the experiments live, one row for each. A query reads at most ${ROWS} experiments. There are no metrics: count experiments by aggregating rows. Experiment ID and Status filters are sent to Statsig; Status takes one value. To read an experiment's results, use Experiment results with its Experiment ID.`,
    maxDimensions: null,
    maxMetrics: null,
    dateRange: null,
    incompatible: [],
    dimensions: [
        dimension({
            name: 'id',
            label: 'Experiment ID',
            type: DimensionType.STRING,
            filterOperators: STATSIG_VALUE_FILTERS,
            description:
                "This is the experiment's ID, its name in lowercase with underscores. Experiment results and Experiment exposures are filtered by it.",
        }),
        dimension({
            name: 'name',
            label: 'Name',
            type: DimensionType.STRING,
            filterOperators: [],
            description: "This is the experiment's display name.",
        }),
        dimension({
            name: 'status',
            label: 'Status',
            type: DimensionType.STRING,
            filterOperators: STATSIG_VALUE_FILTERS,
            description:
                'This is the status of the experiment: setup, active, decision_made, abandoned, archived, experiment_stopped or assignment_stopped.',
            aiHint: 'A running experiment is active. Filter with one status.',
        }),
        dimension({
            name: 'id_type',
            label: 'ID type',
            type: DimensionType.STRING,
            filterOperators: [],
            description:
                'This is the unit the experiment randomizes, such as userID or stableID.',
        }),
        dimension({
            name: 'hypothesis',
            label: 'Hypothesis',
            type: DimensionType.STRING,
            filterOperators: [],
            description: 'This is the statement the experiment tests.',
        }),
        dimension({
            name: 'description',
            label: 'Description',
            type: DimensionType.STRING,
            filterOperators: [],
            description: 'This is the description of the experiment.',
        }),
        dimension({
            name: 'team',
            label: 'Team',
            type: DimensionType.STRING,
            filterOperators: [],
            description:
                'This is the team that owns the experiment, on Enterprise plans.',
        }),
        dimension({
            name: 'tags',
            label: 'Tags',
            type: DimensionType.STRING,
            filterOperators: [],
            description: "These are the experiment's tags, joined with commas.",
        }),
        dimension({
            name: 'creator_name',
            label: 'Creator',
            type: DimensionType.STRING,
            filterOperators: [],
            description: 'This is the name of the person who created it.',
        }),
        dimension({
            name: 'created_date',
            label: 'Created',
            type: DimensionType.DATE,
            filterOperators: [],
            description: 'This is the day the experiment was created, in UTC.',
        }),
        dimension({
            name: 'last_modified_date',
            label: 'Last modified',
            type: DimensionType.DATE,
            filterOperators: [],
            description:
                'This is the day the experiment was last changed, in UTC.',
        }),
        dimension({
            name: 'start_date',
            label: 'Started',
            type: DimensionType.DATE,
            filterOperators: [],
            description:
                'This is the day the experiment started, in UTC. It is empty before it starts.',
        }),
        dimension({
            name: 'end_date',
            label: 'Ended',
            type: DimensionType.DATE,
            filterOperators: [],
            description:
                'This is the day the experiment ended, in UTC. It is empty while it runs.',
        }),
        dimension({
            name: 'control_group_id',
            label: 'Control group ID',
            type: DimensionType.STRING,
            filterOperators: [],
            description: "This is the ID of the experiment's control group.",
        }),
        dimension({
            name: 'targeting_gate_id',
            label: 'Targeting gate ID',
            type: DimensionType.STRING,
            filterOperators: [],
            description:
                'This is the ID of the feature gate a unit must pass to join the experiment.',
        }),
        dimension({
            name: 'primary_metrics',
            label: 'Primary metrics',
            type: DimensionType.STRING,
            filterOperators: [],
            description:
                "These are the names of the experiment's primary metrics, joined with commas.",
        }),
        dimension({
            name: 'health_check_status',
            label: 'Health check status',
            type: DimensionType.STRING,
            filterOperators: [],
            description:
                "This is the overall result of Statsig's health checks: PASSED, FAILED, WAITING, WARNING or NOT_APPLIED.",
        }),
        dimension({
            name: 'is_stale',
            label: 'Stale',
            type: DimensionType.BOOLEAN,
            filterOperators: [],
            description:
                'This says whether Statsig considers the experiment stale, for example in progress and not changed in 30 days.',
        }),
        dimension({
            name: 'url',
            label: 'URL',
            type: DimensionType.STRING,
            filterOperators: [],
            description: 'This is the link to the experiment in Statsig.',
        }),
        dimension({
            name: 'allocation',
            label: 'Allocation',
            type: DimensionType.NUMBER,
            filterOperators: [],
            description:
                'This is the percent of its layer that the experiment is allocated.',
        }),
        dimension({
            name: 'duration',
            label: 'Planned duration',
            type: DimensionType.NUMBER,
            filterOperators: [],
            description:
                'This is the planned length of the experiment in days. It is empty when the experiment ends at a target number of exposures.',
        }),
        dimension({
            name: 'target_exposures',
            label: 'Target exposures',
            type: DimensionType.NUMBER,
            filterOperators: [],
            description:
                'This is the number of exposures that ends the experiment, when it has one.',
        }),
    ],
    metrics: [],
};

/**
 * Pulse results of one experiment, computed by Statsig: one row for each
 * test group and metric, each compared with the control group.
 */
export const STATSIG_EXPERIMENT_RESULTS_EXPLORE: LiveExploreDefinition = {
    name: 'experiment_results',
    label: 'Experiment results',
    description:
        "This explore reads Statsig's Pulse results for one experiment: one row for each test group and metric, compared with the control group. Statsig computes every number.",
    aiHint: 'Filter Experiment ID with one experiment; the query needs it. Without a Results date filter, the results cover the whole experiment; filter Results date with one day for that day. There are no metrics: the numbers are dimensions, one value for each test group and metric, so never sum or average them across rows. Percent change and its confidence interval are in percent. Metric role says whether a metric is primary, secondary or other. A result error, such as no_data, says why a metric has no numbers.',
    maxDimensions: null,
    maxMetrics: null,
    dateRange: null,
    incompatible: [],
    dimensions: [
        dimension({
            name: 'experiment_id',
            label: 'Experiment ID',
            type: DimensionType.STRING,
            filterOperators: STATSIG_VALUE_FILTERS,
            description:
                "This is the experiment's ID. A query needs a filter on it with one experiment.",
            aiHint: 'Required: filter it with one experiment ID from the Experiments explore.',
        }),
        dimension({
            name: 'results_date',
            label: 'Results date',
            type: DimensionType.DATE,
            filterOperators: [FilterOperator.EQUALS],
            description:
                'This is the day of the results. Without a filter, the results cover the whole experiment.',
        }),
        dimension({
            name: 'test_group',
            label: 'Test group',
            type: DimensionType.STRING,
            filterOperators: [],
            description: 'This is the name of the test group.',
        }),
        dimension({
            name: 'test_group_id',
            label: 'Test group ID',
            type: DimensionType.STRING,
            filterOperators: [],
            description: 'This is the ID of the test group.',
        }),
        dimension({
            name: 'control_group',
            label: 'Control group',
            type: DimensionType.STRING,
            filterOperators: [],
            description:
                "This is the name of the experiment's control group, which each test group is compared with.",
        }),
        dimension({
            name: 'control_group_id',
            label: 'Control group ID',
            type: DimensionType.STRING,
            filterOperators: [],
            description: 'This is the ID of the control group.',
        }),
        dimension({
            name: 'metric_id',
            label: 'Metric ID',
            type: DimensionType.STRING,
            filterOperators: [],
            description:
                "This is Statsig's ID of the metric, its name and type.",
        }),
        dimension({
            name: 'metric_name',
            label: 'Metric',
            type: DimensionType.STRING,
            filterOperators: [],
            description: 'This is the name of the metric.',
        }),
        dimension({
            name: 'metric_role',
            label: 'Metric role',
            type: DimensionType.STRING,
            filterOperators: [],
            description:
                'This says how the experiment uses the metric: primary, secondary or other.',
        }),
        dimension({
            name: 'directionality',
            label: 'Desired direction',
            type: DimensionType.STRING,
            filterOperators: [],
            description:
                'This is the direction the metric should move: increase or decrease.',
        }),
        dimension({
            name: 'result_error',
            label: 'Result error',
            type: DimensionType.STRING,
            filterOperators: [],
            description:
                'This says why Statsig has no numbers for the metric, such as no_data. It is empty when there are numbers.',
        }),
        dimension({
            name: 'sprt_decision',
            label: 'Sequential test decision',
            type: DimensionType.STRING,
            filterOperators: [],
            description:
                'This is the decision of the sequential probability ratio test: alternative (significant), null or continue.',
        }),
        dimension({
            name: 'sprt_statsigness',
            label: 'Sequential test direction',
            type: DimensionType.STRING,
            filterOperators: [],
            description:
                "This says whether the sequential test's decision is positive, negative or neutral for the metric's desired direction.",
        }),
        dimension({
            name: 'test_mean',
            label: 'Test mean',
            type: DimensionType.NUMBER,
            filterOperators: [],
            description: "This is the metric's mean in the test group.",
        }),
        dimension({
            name: 'control_mean',
            label: 'Control mean',
            type: DimensionType.NUMBER,
            filterOperators: [],
            description: "This is the metric's mean in the control group.",
        }),
        dimension({
            name: 'test_units',
            label: 'Test units',
            type: DimensionType.NUMBER,
            filterOperators: [],
            description: 'This is the number of units in the test group.',
        }),
        dimension({
            name: 'control_units',
            label: 'Control units',
            type: DimensionType.NUMBER,
            filterOperators: [],
            description: 'This is the number of units in the control group.',
        }),
        dimension({
            name: 'absolute_change',
            label: 'Absolute change',
            type: DimensionType.NUMBER,
            filterOperators: [],
            description:
                "This is the test mean minus the control mean, in the metric's unit.",
        }),
        dimension({
            name: 'percent_change',
            label: 'Percent change',
            type: DimensionType.NUMBER,
            filterOperators: [],
            description:
                'This is the change of the test group against control, in percent.',
        }),
        dimension({
            name: 'confidence_interval_lower',
            label: 'Confidence interval lower',
            type: DimensionType.NUMBER,
            filterOperators: [],
            description:
                "This is the lower bound of the absolute change's confidence interval.",
        }),
        dimension({
            name: 'confidence_interval_upper',
            label: 'Confidence interval upper',
            type: DimensionType.NUMBER,
            filterOperators: [],
            description:
                "This is the upper bound of the absolute change's confidence interval.",
        }),
        dimension({
            name: 'percent_confidence_interval_lower',
            label: 'Percent confidence interval lower',
            type: DimensionType.NUMBER,
            filterOperators: [],
            description:
                "This is the lower bound of the percent change's confidence interval, in percent.",
        }),
        dimension({
            name: 'percent_confidence_interval_upper',
            label: 'Percent confidence interval upper',
            type: DimensionType.NUMBER,
            filterOperators: [],
            description:
                "This is the upper bound of the percent change's confidence interval, in percent.",
        }),
        dimension({
            name: 'p_value',
            label: 'P-value',
            type: DimensionType.NUMBER,
            filterOperators: [],
            description: 'This is the p-value of the change.',
        }),
        dimension({
            name: 'sequential_testing_p_value',
            label: 'Sequential testing p-value',
            type: DimensionType.NUMBER,
            filterOperators: [],
            description:
                'This is the p-value with sequential testing, when the experiment uses it.',
        }),
        dimension({
            name: 'chance_to_beat',
            label: 'Chance to beat control',
            type: DimensionType.NUMBER,
            filterOperators: [],
            description:
                'This is the probability that the test group beats control. Only Bayesian results have it.',
        }),
        dimension({
            name: 'expected_loss',
            label: 'Expected loss',
            type: DimensionType.NUMBER,
            filterOperators: [],
            description:
                'This is the expected loss of shipping the test group. Only Bayesian results have it.',
        }),
        dimension({
            name: 'relative_topline_impact',
            label: 'Relative topline impact',
            type: DimensionType.NUMBER,
            filterOperators: [],
            description:
                "This is the test group's effect on the metric's total across all units, in percent.",
        }),
        dimension({
            name: 'projected_relative_topline_impact',
            label: 'Projected relative topline impact',
            type: DimensionType.NUMBER,
            filterOperators: [],
            description:
                "This is the effect on the metric's total that Statsig projects if the test group ships to everyone, in percent.",
        }),
    ],
    metrics: [],
};

/** Cumulative exposures of one experiment, one row per group per day. */
export const STATSIG_EXPERIMENT_EXPOSURES_EXPLORE: LiveExploreDefinition = {
    name: 'experiment_exposures',
    label: 'Experiment exposures',
    description:
        'This explore reads how many units each group of one Statsig experiment has had exposed, one row for each group and day. Dates are in UTC.',
    aiHint: 'Filter Experiment ID with one experiment; the query needs it. Exposures is cumulative up to the day, so the latest day holds the total; never sum it across days.',
    maxDimensions: null,
    maxMetrics: null,
    dateRange: null,
    incompatible: [],
    dimensions: [
        dimension({
            name: 'experiment_id',
            label: 'Experiment ID',
            type: DimensionType.STRING,
            filterOperators: STATSIG_VALUE_FILTERS,
            description:
                "This is the experiment's ID. A query needs a filter on it with one experiment.",
            aiHint: 'Required: filter it with one experiment ID from the Experiments explore.',
        }),
        dimension({
            name: 'group_id',
            label: 'Group ID',
            type: DimensionType.STRING,
            filterOperators: [],
            description: 'This is the ID of the experiment group.',
        }),
        dimension({
            name: 'group_name',
            label: 'Group',
            type: DimensionType.STRING,
            filterOperators: [],
            description: 'This is the name of the experiment group.',
        }),
        dimension({
            name: 'date',
            label: 'Date',
            type: DimensionType.DATE,
            filterOperators: [],
            description: 'This is the day, in UTC.',
        }),
        dimension({
            name: 'exposures',
            label: 'Exposures',
            type: DimensionType.NUMBER,
            filterOperators: [],
            description:
                'This is the number of units exposed to the group, from the start of the experiment up to the day.',
        }),
    ],
    metrics: [],
};

/** Statsig's feature gates, one row for each. */
export const STATSIG_GATES_EXPLORE: LiveExploreDefinition = {
    name: 'gates',
    label: 'Feature gates',
    description:
        "This explore lists the feature gates of one Statsig project, one row for each gate, with Statsig's own stale classification and recent check rate. Dates are in UTC.",
    aiHint: `Statsig lists the gates live, one row for each, archived gates left out. A query reads at most ${ROWS} gates. There are no metrics: count gates by aggregating rows. Type and Type reason filters are sent to Statsig and take one value each. To find gates to clean up, filter Type with STALE. Exposures past day and past 7 days are Statsig's counts, read 25 gates a call, so only select them when needed. To read a gate's rollout results, use Gate rule results with its Gate ID.`,
    maxDimensions: null,
    maxMetrics: null,
    dateRange: null,
    incompatible: [],
    dimensions: [
        dimension({
            name: 'id',
            label: 'Gate ID',
            type: DimensionType.STRING,
            filterOperators: [],
            description:
                "This is the gate's ID, its name in lowercase with underscores.",
        }),
        dimension({
            name: 'name',
            label: 'Name',
            type: DimensionType.STRING,
            filterOperators: [],
            description: "This is the gate's display name.",
        }),
        dimension({
            name: 'description',
            label: 'Description',
            type: DimensionType.STRING,
            filterOperators: [],
            description: 'This is the description of the gate.',
        }),
        dimension({
            name: 'status',
            label: 'Status',
            type: DimensionType.STRING,
            filterOperators: [],
            description:
                'This is the status of the gate: In Progress, Launched or Disabled.',
        }),
        dimension({
            name: 'type',
            label: 'Type',
            type: DimensionType.STRING,
            filterOperators: STATSIG_VALUE_FILTERS,
            description:
                'This is the type Statsig gives the gate: TEMPORARY, PERMANENT, STALE or TEMPLATE.',
        }),
        dimension({
            name: 'type_reason',
            label: 'Type reason',
            type: DimensionType.STRING,
            filterOperators: STATSIG_VALUE_FILTERS,
            description:
                'This says why Statsig calls the gate stale, such as STALE_PROBABLY_LAUNCHED or STALE_NO_RULES, or NONE.',
        }),
        dimension({
            name: 'id_type',
            label: 'ID type',
            type: DimensionType.STRING,
            filterOperators: [],
            description:
                'This is the unit the gate checks, such as userID or stableID.',
        }),
        dimension({
            name: 'owner_name',
            label: 'Owner',
            type: DimensionType.STRING,
            filterOperators: [],
            description: 'This is the name of the owner of the gate.',
        }),
        dimension({
            name: 'creator_name',
            label: 'Creator',
            type: DimensionType.STRING,
            filterOperators: [],
            description: 'This is the name of the person who created it.',
        }),
        dimension({
            name: 'team',
            label: 'Team',
            type: DimensionType.STRING,
            filterOperators: [],
            description: 'This is the team that owns the gate.',
        }),
        dimension({
            name: 'tags',
            label: 'Tags',
            type: DimensionType.STRING,
            filterOperators: [],
            description: "These are the gate's tags, joined with commas.",
        }),
        dimension({
            name: 'is_enabled',
            label: 'Enabled',
            type: DimensionType.BOOLEAN,
            filterOperators: [],
            description: 'This says whether the gate is turned on.',
        }),
        dimension({
            name: 'created_date',
            label: 'Created',
            type: DimensionType.DATE,
            filterOperators: [],
            description: 'This is the day the gate was created, in UTC.',
        }),
        dimension({
            name: 'last_modified_date',
            label: 'Last modified',
            type: DimensionType.DATE,
            filterOperators: [],
            description: 'This is the day the gate was last changed, in UTC.',
        }),
        dimension({
            name: 'url',
            label: 'URL',
            type: DimensionType.STRING,
            filterOperators: [],
            description: 'This is the link to the gate in Statsig.',
        }),
        dimension({
            name: 'checks_per_hour',
            label: 'Checks per hour',
            type: DimensionType.NUMBER,
            filterOperators: [],
            description:
                'This is how many times an hour the gate was checked recently, as Statsig samples it.',
        }),
        dimension({
            name: 'exposures_past_day',
            label: 'Exposures past day',
            type: DimensionType.NUMBER,
            filterOperators: [],
            description:
                'This is how many exposures Statsig counted for the gate in the past day.',
            aiHint: 'Reading it takes one more call for each 25 gates.',
        }),
        dimension({
            name: 'exposures_past_7_days',
            label: 'Exposures past 7 days',
            type: DimensionType.NUMBER,
            filterOperators: [],
            description:
                'This is how many exposures Statsig counted for the gate in the past 7 days.',
            aiHint: 'Reading it takes one more call for each 25 gates.',
        }),
    ],
    metrics: [],
};

/** One population value per metric, unit type and day. */
export const STATSIG_METRIC_VALUES_EXPLORE: LiveExploreDefinition = {
    name: 'metric_values',
    label: 'Metric values',
    description:
        "This explore reads the daily values Statsig computes for the project's metrics: one value for each metric, unit type and day, across all units. Dates are in UTC.",
    aiHint: `Statsig returns metric values one day a call, so a query reads at most ${STATSIG_METRIC_VALUES_MAX_DAYS} days. Without a Date filter, the query reads the last 7 full days. Filter Metric with one metric name to read fewer rows. There is no breakdown by user, account, country or platform. There are no metrics: Value is already the day's total, so do not sum it across unit types.`,
    maxDimensions: null,
    maxMetrics: null,
    dateRange: { dimension: 'date', defaultDays: 7 },
    incompatible: [],
    dimensions: [
        dimension({
            name: 'date',
            label: 'Date',
            type: DimensionType.DATE,
            filterOperators: STATSIG_DATE_FILTERS,
            description: 'This is the day of the value, in UTC.',
            aiHint: `Without a Date filter, the query reads the last 7 full days. A range takes at most ${STATSIG_METRIC_VALUES_MAX_DAYS} days.`,
        }),
        dimension({
            name: 'metric_name',
            label: 'Metric',
            type: DimensionType.STRING,
            filterOperators: STATSIG_VALUE_FILTERS,
            description: 'This is the name of the metric, such as dau.',
        }),
        dimension({
            name: 'metric_type',
            label: 'Metric type',
            type: DimensionType.STRING,
            filterOperators: STATSIG_VALUE_FILTERS,
            description:
                'This is the type of the metric, such as user, event_count or sum.',
        }),
        dimension({
            name: 'display_name',
            label: 'Display name',
            type: DimensionType.STRING,
            filterOperators: [],
            description: 'This is the name Statsig shows for the metric.',
        }),
        dimension({
            name: 'unit_type',
            label: 'Unit type',
            type: DimensionType.STRING,
            filterOperators: [],
            description:
                'This is the unit the value counts, such as userID, stableID or overall.',
        }),
        dimension({
            name: 'value',
            label: 'Value',
            type: DimensionType.NUMBER,
            filterOperators: [],
            description: "This is the metric's value for the day.",
        }),
        dimension({
            name: 'numerator',
            label: 'Numerator',
            type: DimensionType.NUMBER,
            filterOperators: [],
            description:
                "This is the numerator of a ratio metric's value, when it has one.",
        }),
        dimension({
            name: 'denominator',
            label: 'Denominator',
            type: DimensionType.NUMBER,
            filterOperators: [],
            description:
                "This is the denominator of a ratio metric's value, when it has one.",
        }),
        dimension({
            name: 'input_rows',
            label: 'Input rows',
            type: DimensionType.NUMBER,
            filterOperators: [],
            description:
                'This is how many rows Statsig computed the value from.',
        }),
    ],
    metrics: [],
};

/** Metric fields every Pulse result shares, with labels for the two sides it compares. */
const resultMetricDimensions = ({
    test,
    control,
}: {
    test: string;
    control: string;
}) => [
    dimension({
        name: 'metric_id',
        label: 'Metric ID',
        type: DimensionType.STRING,
        filterOperators: [],
        description: "This is Statsig's ID of the metric, its name and type.",
    }),
    dimension({
        name: 'metric_name',
        label: 'Metric',
        type: DimensionType.STRING,
        filterOperators: [],
        description: 'This is the name of the metric.',
    }),
    dimension({
        name: 'directionality',
        label: 'Desired direction',
        type: DimensionType.STRING,
        filterOperators: [],
        description:
            'This is the direction the metric should move: increase or decrease.',
    }),
    dimension({
        name: 'result_error',
        label: 'Result error',
        type: DimensionType.STRING,
        filterOperators: [],
        description:
            'This says why Statsig has no numbers for the metric, such as no_data. It is empty when there are numbers.',
    }),
    dimension({
        name: 'test_mean',
        label: `${test} mean`,
        type: DimensionType.NUMBER,
        filterOperators: [],
        description: `This is the metric's mean among ${test.toLowerCase()} units.`,
    }),
    dimension({
        name: 'control_mean',
        label: `${control} mean`,
        type: DimensionType.NUMBER,
        filterOperators: [],
        description: `This is the metric's mean among ${control.toLowerCase()} units.`,
    }),
    dimension({
        name: 'test_units',
        label: `${test} units`,
        type: DimensionType.NUMBER,
        filterOperators: [],
        description: `This is the number of ${test.toLowerCase()} units.`,
    }),
    dimension({
        name: 'control_units',
        label: `${control} units`,
        type: DimensionType.NUMBER,
        filterOperators: [],
        description: `This is the number of ${control.toLowerCase()} units.`,
    }),
    dimension({
        name: 'absolute_change',
        label: 'Absolute change',
        type: DimensionType.NUMBER,
        filterOperators: [],
        description: `This is the ${test.toLowerCase()} mean minus the ${control.toLowerCase()} mean, in the metric's unit.`,
    }),
    dimension({
        name: 'percent_change',
        label: 'Percent change',
        type: DimensionType.NUMBER,
        filterOperators: [],
        description: `This is the change of ${test.toLowerCase()} units against ${control.toLowerCase()} units, in percent.`,
    }),
    dimension({
        name: 'confidence_interval_lower',
        label: 'Confidence interval lower',
        type: DimensionType.NUMBER,
        filterOperators: [],
        description:
            "This is the lower bound of the absolute change's confidence interval.",
    }),
    dimension({
        name: 'confidence_interval_upper',
        label: 'Confidence interval upper',
        type: DimensionType.NUMBER,
        filterOperators: [],
        description:
            "This is the upper bound of the absolute change's confidence interval.",
    }),
    dimension({
        name: 'percent_confidence_interval_lower',
        label: 'Percent confidence interval lower',
        type: DimensionType.NUMBER,
        filterOperators: [],
        description:
            "This is the lower bound of the percent change's confidence interval, in percent.",
    }),
    dimension({
        name: 'percent_confidence_interval_upper',
        label: 'Percent confidence interval upper',
        type: DimensionType.NUMBER,
        filterOperators: [],
        description:
            "This is the upper bound of the percent change's confidence interval, in percent.",
    }),
    dimension({
        name: 'p_value',
        label: 'P-value',
        type: DimensionType.NUMBER,
        filterOperators: [],
        description: 'This is the p-value of the change.',
    }),
];

/**
 * One metric's Pulse result for one test group of one experiment, broken
 * down by Statsig's own dimensions, such as country or platform.
 */
export const STATSIG_EXPERIMENT_DIMENSION_RESULTS_EXPLORE: LiveExploreDefinition =
    {
        name: 'experiment_dimension_results',
        label: 'Experiment results by dimension',
        description:
            "This explore reads one metric's Pulse result for one test group of one Statsig experiment, broken down by the dimensions Statsig computes, such as country or platform. Statsig computes every number.",
        aiHint: 'Filter Experiment ID, Metric ID and Test group ID with one value each; the query needs all three. Experiment results lists the metric IDs (name::type) and test group IDs. Each row is one dimension value, compared with the control group. The row whose dimension is !statsig_topline is the result across all units. There are no metrics: never sum or average the numbers across rows. Statsig only computes dimensions an experiment is set up for; without them, only the topline row comes back.',
        maxDimensions: null,
        maxMetrics: null,
        dateRange: null,
        incompatible: [],
        dimensions: [
            dimension({
                name: 'experiment_id',
                label: 'Experiment ID',
                type: DimensionType.STRING,
                filterOperators: STATSIG_VALUE_FILTERS,
                description:
                    "This is the experiment's ID. A query needs a filter on it with one experiment.",
                aiHint: 'Required: filter it with one experiment ID from the Experiments explore.',
            }),
            dimension({
                name: 'results_date',
                label: 'Results date',
                type: DimensionType.DATE,
                filterOperators: [FilterOperator.EQUALS],
                description:
                    'This is the day of the results. Without a filter, the results cover the whole experiment.',
            }),
            dimension({
                name: 'test_group',
                label: 'Test group',
                type: DimensionType.STRING,
                filterOperators: [],
                description: 'This is the name of the test group.',
            }),
            dimension({
                name: 'test_group_id',
                label: 'Test group ID',
                type: DimensionType.STRING,
                filterOperators: STATSIG_VALUE_FILTERS,
                description:
                    'This is the ID of the test group. A query needs a filter on it with one test group.',
                aiHint: 'Required: filter it with one test group ID from Experiment results.',
            }),
            dimension({
                name: 'control_group',
                label: 'Control group',
                type: DimensionType.STRING,
                filterOperators: [],
                description:
                    "This is the name of the experiment's control group.",
            }),
            dimension({
                name: 'control_group_id',
                label: 'Control group ID',
                type: DimensionType.STRING,
                filterOperators: [],
                description: 'This is the ID of the control group.',
            }),
            dimension({
                name: 'dimension',
                label: 'Dimension',
                type: DimensionType.STRING,
                filterOperators: [],
                description:
                    'This is the dimension Statsig breaks the result down by, such as country. !statsig_topline marks the result across all units.',
            }),
            dimension({
                name: 'dimension_value',
                label: 'Dimension value',
                type: DimensionType.STRING,
                filterOperators: [],
                description:
                    'This is the value of the dimension, such as US for country.',
            }),
            ...resultMetricDimensions({ test: 'Test', control: 'Control' }).map(
                (field) =>
                    field.name === 'metric_id'
                        ? {
                              ...field,
                              filterOperators: STATSIG_VALUE_FILTERS,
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
export const STATSIG_GATE_RULE_RESULTS_EXPLORE: LiveExploreDefinition = {
    name: 'gate_rule_results',
    label: 'Gate rule results',
    description:
        "This explore reads Statsig's Pulse results for the rules of one feature gate: for each rule and monitoring metric, units that pass the rule compared with units that fail it. Statsig computes every number.",
    aiHint: 'Filter Gate ID with one gate; the query needs it. Each rule of the gate takes one call; filter Rule ID with one rule to read just that one. Pass is units the rule lets through, Fail is units it holds back, so a rule at 100% pass has no Fail side and often no results. There are no metrics: never sum or average the numbers across rows.',
    maxDimensions: null,
    maxMetrics: null,
    dateRange: null,
    incompatible: [],
    dimensions: [
        dimension({
            name: 'gate_id',
            label: 'Gate ID',
            type: DimensionType.STRING,
            filterOperators: STATSIG_VALUE_FILTERS,
            description:
                "This is the gate's ID. A query needs a filter on it with one gate.",
            aiHint: 'Required: filter it with one gate ID from the Feature gates explore.',
        }),
        dimension({
            name: 'rule_id',
            label: 'Rule ID',
            type: DimensionType.STRING,
            filterOperators: STATSIG_VALUE_FILTERS,
            description: 'This is the ID of the rule.',
        }),
        dimension({
            name: 'rule_name',
            label: 'Rule',
            type: DimensionType.STRING,
            filterOperators: [],
            description: 'This is the name of the rule.',
        }),
        dimension({
            name: 'pass_percentage',
            label: 'Pass percentage',
            type: DimensionType.NUMBER,
            filterOperators: [],
            description:
                'This is the percent of matching units the rule lets through.',
        }),
        dimension({
            name: 'results_date',
            label: 'Results date',
            type: DimensionType.DATE,
            filterOperators: [],
            description: 'This is the day of the results.',
        }),
        ...resultMetricDimensions({ test: 'Pass', control: 'Fail' }),
    ],
    metrics: [],
};

/** Raw custom events from Statsig's Logs Explorer, one row for each. */
export const STATSIG_RECENT_EVENTS_EXPLORE: LiveExploreDefinition = {
    name: 'recent_events',
    label: 'Recent events',
    description: `This explore reads the custom events Statsig received over a window of at most ${STATSIG_EVENTS_MAX_DAYS} days, one row for each event, newest first. Timestamps are in UTC.`,
    aiHint: `Statsig's Logs Explorer reads a window of at most ${STATSIG_EVENTS_MAX_DAYS} days; without a Timestamp filter, the query reads today and yesterday in UTC. A query reads at most ${ROWS} events, so this is for recent activity, not history or totals. Filter Event name with one name to read only that event. There are no metrics: count events by aggregating rows. Value is the text the event was logged with.`,
    maxDimensions: null,
    maxMetrics: null,
    dateRange: { dimension: 'timestamp', defaultDays: 2 },
    incompatible: [],
    dimensions: [
        dimension({
            name: 'timestamp',
            label: 'Timestamp',
            type: DimensionType.TIMESTAMP,
            filterOperators: STATSIG_DATE_FILTERS,
            description: 'This is when Statsig received the event, in UTC.',
            aiHint: `Without a filter, the query reads today and yesterday. A range takes at most ${STATSIG_EVENTS_MAX_DAYS} days.`,
        }),
        dimension({
            name: 'event_name',
            label: 'Event name',
            type: DimensionType.STRING,
            filterOperators: STATSIG_VALUE_FILTERS,
            description: 'This is the name the event was logged with.',
        }),
        dimension({
            name: 'user_id',
            label: 'User ID',
            type: DimensionType.STRING,
            filterOperators: [],
            description: 'This is the user ID the event was logged for.',
        }),
        dimension({
            name: 'value',
            label: 'Value',
            type: DimensionType.STRING,
            filterOperators: [],
            description:
                'This is the value the event was logged with, as text.',
        }),
        dimension({
            name: 'sdk_type',
            label: 'SDK',
            type: DimensionType.STRING,
            filterOperators: [],
            description: 'This is the SDK that sent the event.',
        }),
        dimension({
            name: 'sdk_version',
            label: 'SDK version',
            type: DimensionType.STRING,
            filterOperators: [],
            description: 'This is the version of the SDK that sent the event.',
        }),
    ],
    metrics: [],
};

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

export const statsigModel: LiveModel<ApiConnectorType.STATSIG> = {
    explores: STATSIG_EXPLORES,
};
