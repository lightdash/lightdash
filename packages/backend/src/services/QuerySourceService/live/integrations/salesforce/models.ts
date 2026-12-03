import { MetricType } from '@lightdash/common';
import {
    buildLiveExploreDefinition,
    buildLiveExploreDefinitions,
    toLiveColumnKey,
    type LiveCatalogColumn,
    type LiveCatalogTable,
    type LiveDefaultModel,
    type LiveExploreDefinition,
    type LiveModelDimension,
    type LiveModelFields,
    type LiveModelMetric,
    type LiveModels,
} from '../../sdk';
import {
    SALESFORCE_MAX_AGGREGATE_ROWS,
    SALESFORCE_MAX_RECORD_ROWS,
} from './api';
import {
    isSalesforceSystemColumn,
    SALESFORCE_MAX_LISTED_VALUES,
    SALESFORCE_RECORD_COLUMNS,
    SALESFORCE_TABLES,
    toSalesforceFieldColumns,
} from './catalog';

/** The coarser grains of a date, as fields name them, by SOQL date function. */
const GRAINS = [
    { fn: 'CALENDAR_MONTH', period: 'month' },
    { fn: 'CALENDAR_QUARTER', period: 'quarter' },
    { fn: 'CALENDAR_YEAR', period: 'year' },
] as const;

/** What every object's explore reads: how its rows come back. */
const SALESFORCE_RECORDS_HINT = `Read live with SOQL. With a metric, Salesforce groups and totals the records itself and returns at most ${SALESFORCE_MAX_AGGREGATE_ROWS.toLocaleString('en-US')} rows in one call. Without a metric it lists records, at most ${SALESFORCE_MAX_RECORD_ROWS.toLocaleString('en-US')} per query. Date and time fields group by day, month, quarter or year (UTC); filter the base date field, not its grains. Long text, multi-select picklists and decimal fields are not offered as dimensions. Lookup fields have a companion "<name> name" field read through the lookup. Picklist values are listed in the field's description.`;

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

/** Every object's model has the same declared fields. */
const RESERVED_NAMES = new Set(
    [...RECORD_DIMENSIONS, ...RECORD_METRICS].map(
        ({ name, column }) => name ?? column,
    ),
);

/**
 * A field's name, from its API name alone so it never changes. API names
 * are unique ignoring case, and none has a double underscore before its
 * end, so `__month` and `__sum` suffixes can't meet another field.
 */
const toName = (apiName: string, suffix?: string) => {
    const base = apiName.toLowerCase();
    const name = suffix ? `${base}__${suffix}` : base;
    return RESERVED_NAMES.has(name) ? `field_${name}` : name;
};

const AGGREGATES = [
    { fn: 'SUM', suffix: 'sum', type: MetricType.SUM, label: 'Total' },
    { fn: 'AVG', suffix: 'avg', type: MetricType.AVERAGE, label: 'Average' },
    { fn: 'MIN', suffix: 'min', type: MetricType.MIN, label: 'Lowest' },
    { fn: 'MAX', suffix: 'max', type: MetricType.MAX, label: 'Highest' },
] as const;

/** The SOQL function a column applies, if any, and the field or lookup it reads. */
const readVendorKey = (vendorKey: string) => {
    const [, fn, apiName] = /^([A-Z_]+)\((.*)\)$/.exec(vendorKey) ?? [];
    return fn === undefined ? { apiName: vendorKey } : { fn, apiName };
};

const isExtreme = (vendorKey: string) => /^(MIN|MAX)\(/.test(vendorKey);

/** Minimums and maximums, and system fields, start hidden from the field list. */
export const isSalesforceSystemField = (apiName: string) =>
    isExtreme(apiName) || isSalesforceSystemColumn(apiName);

const toOnByDefault = ({ system, vendorKey }: LiveCatalogColumn) =>
    system || isExtreme(vendorKey) ? { onByDefault: false } : {};

/** The picklist values a column lists, as value (label), and how many more it has. */
const describeValues = ({ options = [], facts }: LiveCatalogColumn) => {
    if (options.length === 0) return '';
    const more = Number(facts?.picklistCount ?? 0) - options.length;
    return `Values: ${options
        .map(({ value, label }) =>
            label !== value ? `${value} (${label})` : value,
        )
        .join(', ')}${more > 0 ? ` and ${more} more` : ''}.`;
};

/** A field's dimension: its description, with its API name in the AI hint. */
const toFieldDimension = (
    col: LiveCatalogColumn,
    apiName: string,
): LiveModelDimension => {
    const label = col.label ?? apiName;
    const values = describeValues(col);
    return {
        name: toName(apiName),
        column: col.key,
        label,
        description: [
            col.description ?? `The ${label} field in Salesforce.`,
            values,
            // A date and time is grouped by its day
            col.vendorType === 'datetime' ? 'Shown as the day, in UTC.' : '',
        ]
            .filter(Boolean)
            .join(' '),
        aiHint: [
            `Salesforce API name: ${apiName}.`,
            values
                ? `Picklist values are listed as value (label), up to ${SALESFORCE_MAX_LISTED_VALUES} active ones.`
                : '',
        ]
            .filter(Boolean)
            .join(' '),
    };
};

const toDimension = (col: LiveCatalogColumn): LiveModelDimension => {
    const { fn, apiName } = readVendorKey(col.vendorKey);
    const label = col.label ?? apiName;
    const grain = GRAINS.find((candidate) => candidate.fn === fn);
    if (grain) {
        return {
            name: toName(apiName, grain.period),
            column: col.key,
            label: `${label} ${grain.period}`,
            description: `${label} by ${grain.period}, shown as the period's first day, in UTC.`,
            aiHint: GRAIN_AI_HINT,
        };
    }
    if (fn === undefined && apiName.endsWith('.Name')) {
        return {
            name: toName(apiName.slice(0, -'.Name'.length), 'name'),
            column: col.key,
            label: `${label.replace(/ ID$/, '')} name`,
            description: `Name of the ${String(col.facts?.referenceTo ?? '')
                .split(',')
                .join(' or ')} in ${label}.`,
            aiHint: 'Read through the lookup relationship.',
        };
    }
    return toFieldDimension(col, apiName);
};

/**
 * The fields over the columns an object's describe adds: a dimension per
 * column to group by, labelled as Salesforce labels its field, and a
 * metric per sum, average, minimum and maximum. System fields, and
 * minimums and maximums, start off.
 */
const toSalesforceFields = (
    columns: readonly LiveCatalogColumn[],
): Required<LiveModelFields> => {
    const read = columns.map((col) => {
        const { fn, apiName } = readVendorKey(col.vendorKey);
        const aggregate = AGGREGATES.find((candidate) => candidate.fn === fn);
        return { col, apiName, aggregate };
    });
    return {
        dimensions: read.flatMap(({ col, aggregate }) =>
            aggregate ? [] : [{ ...toDimension(col), ...toOnByDefault(col) }],
        ),
        metrics: read.flatMap(({ col, apiName, aggregate }) => {
            if (!aggregate) return [];
            const label = `${aggregate.label} ${col.label ?? apiName}`;
            return [
                {
                    name: toName(apiName, aggregate.suffix),
                    column: col.key,
                    label,
                    description: `${label} of the matching records.`,
                    aiHint: `Computed by Salesforce (${aggregate.fn}); sum is not offered for percent fields.`,
                    type: aggregate.type,
                    ...toOnByDefault(col),
                },
            ];
        }),
    };
};

/**
 * The explore with the fields its object's describe lists after its own;
 * system fields start off.
 */
export const withSalesforceFields = <D extends LiveExploreDefinition>(
    definition: D,
    describeBody: unknown,
): D => {
    const columns = toSalesforceFieldColumns(
        describeBody,
        [...definition.dimensions, ...definition.metrics].map(
            (field) => field.column ?? toLiveColumnKey(field.apiName),
        ),
    );
    if (columns.length === 0) {
        return definition;
    }
    const table = definition.table ?? definition.name;
    const scanned = buildLiveExploreDefinition(
        {
            name: table,
            maxDimensions: null,
            maxMetrics: null,
            dateRange: null,
            incompatible: [],
            columns,
        },
        {
            name: definition.name,
            table,
            label: definition.label,
            description: definition.description,
            ...toSalesforceFields(columns),
        },
    );
    return {
        ...definition,
        dimensions: [...definition.dimensions, ...scanned.dimensions],
        metrics: [...definition.metrics, ...scanned.metrics],
    };
};

const RECORD_COLUMN_KEYS = new Set(
    SALESFORCE_RECORD_COLUMNS.map(({ key }) => key),
);

/**
 * A discovered object's model: the fields every record has, then the ones
 * over the columns its describe added. It starts off, so an admin turns on
 * the objects people need.
 */
const toSalesforceDiscoveredModel = (
    table: LiveCatalogTable,
): LiveDefaultModel => {
    const label = table.label ?? table.name;
    const records = toSalesforceRecordsModel({
        name: table.name,
        label,
        description: `${label} in Salesforce${
            table.facts?.custom ? ' (a custom object)' : ''
        }, one row per record, with their fields.`,
    });
    const scanned = toSalesforceFields(
        table.columns.filter(({ key }) => !RECORD_COLUMN_KEYS.has(key)),
    );
    return {
        ...records,
        onByDefault: false,
        dimensions: [...records.dimensions, ...scanned.dimensions],
        metrics: [...records.metrics, ...scanned.metrics],
    };
};

/**
 * The declared objects' models, each gaining the fields of its org's
 * columns, then one per object a Refresh finds.
 */
export const salesforceModels: LiveModels = {
    declared: SALESFORCE_MODELS,
    toModel: toSalesforceDiscoveredModel,
    toFields: ({ columns }) => toSalesforceFields(columns),
};
