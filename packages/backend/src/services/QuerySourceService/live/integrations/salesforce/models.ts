import { MetricType, TimeFrames } from '@lightdash/common';
import {
    buildLiveExploreDefinitions,
    toLiveColumnKey,
    type LiveDefaultModel,
    type LiveModelDimension,
    type LiveModelMetric,
    type LiveModels,
} from '../../sdk';
import {
    SALESFORCE_MAX_AGGREGATE_ROWS,
    SALESFORCE_MAX_RECORD_ROWS,
} from './api';
import { SALESFORCE_TABLES } from './catalog';

/** The coarser grains of a date, as fields name them, by SOQL date function. */
const GRAINS = [
    { fn: 'CALENDAR_MONTH', period: 'month' },
    { fn: 'CALENDAR_QUARTER', period: 'quarter' },
    { fn: 'CALENDAR_YEAR', period: 'year' },
] as const;

/** What every object's explore reads: how its rows come back. */
const SALESFORCE_RECORDS_HINT = `Read live with SOQL. With a metric, Salesforce groups and totals the records itself and returns at most ${SALESFORCE_MAX_AGGREGATE_ROWS.toLocaleString('en-US')} rows in one call. Without a metric it lists records, at most ${SALESFORCE_MAX_RECORD_ROWS.toLocaleString('en-US')} per query. Date and time fields group by day, month, quarter or year (UTC); filter the base date field, not its grains. Long text, multi-select picklists and decimal fields are not offered as dimensions. Lookup fields have a companion "<name> name" field read through the lookup.`;

const GRAIN_AI_HINT =
    'Salesforce groups it with CALENDAR_* functions in UTC. Filter the base date field, not this one.';

/** The record's ID and when it was created, as every object's model names them. */
const RECORD_DIMENSIONS: LiveModelDimension[] = [
    {
        name: 'record_id',
        column: 'id',
        label: 'Record ID',
        description: "Salesforce's 18-character ID for the record.",
    },
    {
        name: 'created_at',
        column: 'created_date',
        label: 'Created',
        description: 'When the record was created, in UTC.',
        aiHint: 'Listed as is; with a metric it groups by day, month, quarter or year.',
    },
    {
        name: 'created_at_day',
        column: 'day_only_created_date',
        label: 'Created day',
        description: 'Day the record was created, in UTC.',
    },
    ...GRAINS.map(({ fn, period }): LiveModelDimension => ({
        name: `created_at_${period}`,
        column: toLiveColumnKey(`${fn}(CreatedDate)`),
        label: `Created ${period}`,
        description: `${period.charAt(0).toUpperCase()}${period.slice(1)} the record was created, shown as its first day, in UTC.`,
        aiHint: GRAIN_AI_HINT,
    })),
];

const RECORD_METRICS: LiveModelMetric[] = [
    {
        name: 'count',
        column: 'count_id',
        label: 'Count',
        type: MetricType.COUNT,
        description: 'Number of records that match.',
        aiHint: 'Counted by Salesforce in one call, whatever the number of records.',
    },
];

/** A default model of one object's records, with the fields every record has. */
const toSalesforceRecordsModel = ({
    name,
    label,
    description,
}: Pick<
    LiveDefaultModel,
    'name' | 'label' | 'description'
>): LiveDefaultModel => ({
    name,
    table: name,
    label,
    description,
    aiHint: SALESFORCE_RECORDS_HINT,
    dimensions: RECORD_DIMENSIONS,
    metrics: RECORD_METRICS,
});

/** Opportunities first: an integration's first explore is its main one. */
export const SALESFORCE_MODELS = [
    toSalesforceRecordsModel({
        name: 'opportunities',
        label: 'Opportunities',
        description:
            'Opportunities in Salesforce, one row per opportunity, with their fields.',
    }),
    toSalesforceRecordsModel({
        name: 'accounts',
        label: 'Accounts',
        description:
            'Accounts in Salesforce, one row per account, with their fields.',
    }),
    toSalesforceRecordsModel({
        name: 'leads',
        label: 'Leads',
        description:
            'Leads in Salesforce, one row per lead, with their fields.',
    }),
    toSalesforceRecordsModel({
        name: 'contacts',
        label: 'Contacts',
        description:
            'Contacts in Salesforce, one row per contact, with their fields.',
    }),
];

export const SALESFORCE_EXPLORES = buildLiveExploreDefinitions(
    { tables: SALESFORCE_TABLES },
    SALESFORCE_MODELS,
);

export const [
    SALESFORCE_OPPORTUNITIES_EXPLORE,
    SALESFORCE_ACCOUNTS_EXPLORE,
    SALESFORCE_LEADS_EXPLORE,
    SALESFORCE_CONTACTS_EXPLORE,
] = SALESFORCE_EXPLORES;

/** The metric type of each total Salesforce computes of a field. */
const METRIC_TYPES: Record<string, MetricType> = {
    count: MetricType.COUNT,
    sum: MetricType.SUM,
    average: MetricType.AVERAGE,
    min: MetricType.MIN,
    max: MetricType.MAX,
};

/**
 * What a scanned column's field adds to its default: a total's metric
 * type, minimums and maximums starting off, and a hint for agents.
 */
const describeSalesforceColumn: NonNullable<LiveModels['describeColumn']> = (
    col,
) => {
    const as = col.derived?.as ?? '';
    if (col.regroup) {
        return {
            type: METRIC_TYPES[as],
            aiHint: 'Computed by Salesforce in one call, whatever the number of records.',
            ...(as === 'min' || as === 'max' ? { onByDefault: false } : {}),
        };
    }
    if (col.grain && col.grain.grain !== TimeFrames.DAY) {
        return { aiHint: GRAIN_AI_HINT };
    }
    if (as === 'name') {
        return { aiHint: 'Read through the lookup relationship.' };
    }
    if (col.options) {
        return {
            aiHint: `Stored values: ${col.options
                .map(({ value }) => value)
                .join(', ')}.`,
        };
    }
    return {};
};

/**
 * The declared objects' models, then the default model of each object a
 * Refresh finds. A found object starts off, so an admin turns on the
 * objects people need.
 */
export const salesforceModels: LiveModels = {
    declared: SALESFORCE_MODELS,
    describeTable: () => ({
        onByDefault: false,
        aiHint: SALESFORCE_RECORDS_HINT,
    }),
    describeColumn: describeSalesforceColumn,
};
