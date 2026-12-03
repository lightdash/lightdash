import {
    ApiConnectorType,
    DimensionType,
    FilterOperator,
    getSalesforceDescribePath,
    MetricType,
    SALESFORCE_DISCOVERABLE_OBJECTS,
    SALESFORCE_LIMITS_PATH,
    SALESFORCE_OBJECTS,
    SALESFORCE_SOBJECTS_PATH,
    TimeFrames,
} from '@lightdash/common';
import { z } from 'zod';
import {
    ADDITIVE,
    buildLiveExploreDefinition,
    buildLiveExploreDefinitions,
    column,
    defineLiveCatalogModel,
    pickLiveFields,
    toLiveColumnKey,
    toLiveModelName,
    toUniqueLiveColumnKeys,
    type LiveCatalog,
    type LiveCatalogColumn,
    type LiveCatalogTable,
    type LiveDefaultModel,
    type LiveExploreDefinition,
    type LiveModel,
    type LiveModelDimension,
    type LiveModelMetric,
    type LiveRuntime,
} from '../../sdk';
import {
    isSalesforceDiscoverableObject,
    SALESFORCE_MAX_AGGREGATE_ROWS,
    SALESFORCE_MAX_RECORD_ROWS,
    SalesforceObjectAccessError,
    toSalesforceObject,
} from './api';

export const SALESFORCE_TEXT_FILTERS = [
    FilterOperator.EQUALS,
    FilterOperator.NOT_EQUALS,
    FilterOperator.INCLUDE,
    FilterOperator.NOT_INCLUDE,
    FilterOperator.STARTS_WITH,
    FilterOperator.ENDS_WITH,
    FilterOperator.NULL,
    FilterOperator.NOT_NULL,
];

/** Picklists and ids match whole values. */
export const SALESFORCE_CHOICE_FILTERS = [
    FilterOperator.EQUALS,
    FilterOperator.NOT_EQUALS,
    FilterOperator.NULL,
    FilterOperator.NOT_NULL,
];

export const SALESFORCE_NUMBER_FILTERS = [
    FilterOperator.EQUALS,
    FilterOperator.NOT_EQUALS,
    FilterOperator.GREATER_THAN,
    FilterOperator.GREATER_THAN_OR_EQUAL,
    FilterOperator.LESS_THAN,
    FilterOperator.LESS_THAN_OR_EQUAL,
    FilterOperator.IN_BETWEEN,
    FilterOperator.NULL,
    FilterOperator.NOT_NULL,
];

export const SALESFORCE_DATE_FILTERS = [
    FilterOperator.EQUALS,
    FilterOperator.IN_THE_PAST,
    FilterOperator.NOT_IN_THE_PAST,
    FilterOperator.IN_THE_CURRENT,
    FilterOperator.IN_BETWEEN,
    FilterOperator.GREATER_THAN,
    FilterOperator.GREATER_THAN_OR_EQUAL,
    FilterOperator.LESS_THAN,
    FilterOperator.LESS_THAN_OR_EQUAL,
    FilterOperator.NULL,
    FilterOperator.NOT_NULL,
];

export const SALESFORCE_BOOLEAN_FILTERS = [FilterOperator.EQUALS];

/** HAVING compares a metric with a number. */
export const SALESFORCE_METRIC_FILTERS = [
    FilterOperator.EQUALS,
    FilterOperator.NOT_EQUALS,
    FilterOperator.GREATER_THAN,
    FilterOperator.GREATER_THAN_OR_EQUAL,
    FilterOperator.LESS_THAN,
    FilterOperator.LESS_THAN_OR_EQUAL,
    FilterOperator.IN_BETWEEN,
];

/** The coarser grains of a date, each a SOQL date function. */
const GRAINS = [
    {
        suffix: 'month',
        fn: 'CALENDAR_MONTH',
        label: 'month',
        grain: TimeFrames.MONTH,
    },
    {
        suffix: 'quarter',
        fn: 'CALENDAR_QUARTER',
        label: 'quarter',
        grain: TimeFrames.QUARTER,
    },
    {
        suffix: 'year',
        fn: 'CALENDAR_YEAR',
        label: 'year',
        grain: TimeFrames.YEAR,
    },
] as const;

/** The columns every object's table has: the record's ID, when it was created, and Salesforce's count. */
const RECORD_COLUMNS = [
    column({
        vendorKey: 'Id',
        type: DimensionType.STRING,
        filterOperators: [FilterOperator.EQUALS, FilterOperator.NOT_EQUALS],
    }),
    column({
        vendorKey: 'CreatedDate',
        type: DimensionType.TIMESTAMP,
        filterOperators: SALESFORCE_DATE_FILTERS,
    }),
    column({
        vendorKey: 'DAY_ONLY(CreatedDate)',
        type: DimensionType.DATE,
        filterOperators: SALESFORCE_DATE_FILTERS,
        grain: { column: 'created_date', grain: TimeFrames.DAY },
    }),
    ...GRAINS.map(({ fn, grain }) =>
        column({
            vendorKey: `${fn}(CreatedDate)`,
            type: DimensionType.DATE,
            filterOperators: [],
            grain: { column: 'created_date', grain },
        }),
    ),
    column({
        vendorKey: 'COUNT(Id)',
        type: DimensionType.NUMBER,
        filterOperators: SALESFORCE_METRIC_FILTERS,
        regroup: ADDITIVE,
    }),
];

/** One object's table of records, read with SOQL. */
const toSalesforceRecordsTable = (
    name: string,
    apiName?: string,
): LiveCatalogTable => ({
    name,
    ...(apiName !== undefined ? { apiName } : {}),
    maxDimensions: null,
    maxMetrics: null,
    dateRange: null,
    incompatible: [],
    columns: RECORD_COLUMNS,
});

/** The declared objects' tables, named like their explores. */
const SALESFORCE_TABLE_NAMES = [
    'opportunities',
    'accounts',
    'leads',
    'contacts',
] as const;

/** What Salesforce offers: each declared object's records. */
export const SALESFORCE_CATALOG: LiveCatalog = {
    kind: 'records',
    tables: SALESFORCE_TABLE_NAMES.map((name) =>
        toSalesforceRecordsTable(name),
    ),
};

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
    ...GRAINS.map(({ suffix, fn, label }): LiveModelDimension => ({
        name: `created_at_${suffix}`,
        column: toLiveColumnKey(`${fn}(CreatedDate)`),
        label: `Created ${label}`,
        description: `${label.charAt(0).toUpperCase()}${label.slice(1)} the record was created, shown as its first day, in UTC.`,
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
    SALESFORCE_CATALOG,
    SALESFORCE_MODELS,
);

export const [
    SALESFORCE_OPPORTUNITIES_EXPLORE,
    SALESFORCE_ACCOUNTS_EXPLORE,
    SALESFORCE_LEADS_EXPLORE,
    SALESFORCE_CONTACTS_EXPLORE,
] = SALESFORCE_EXPLORES;

/** One object's describe from a scan; anything else reads as none. */
export const readSalesforceDescribe = (
    scanned: unknown,
    object: string,
): unknown =>
    scanned !== null &&
    typeof scanned === 'object' &&
    Object.hasOwn(scanned, object)
        ? (scanned as Record<string, unknown>)[object]
        : undefined;

/** Picklist values a field's description lists; a Refresh stores no more. */
const MAX_LISTED_VALUES = 25;

/**
 * A describe's field, keeping only its first MAX_LISTED_VALUES active
 * picklist values and how many it has, so a Refresh stores a few KB per
 * object rather than every inactive and long-tail value.
 */
const describeFieldSchema = z
    .object({
        name: z.string(),
        label: z.string(),
        type: z.string(),
        groupable: z.boolean().optional(),
        filterable: z.boolean().optional(),
        aggregatable: z.boolean().optional(),
        calculated: z.boolean().optional(),
        deprecatedAndHidden: z.boolean().optional(),
        inlineHelpText: z.string().nullable().optional(),
        relationshipName: z.string().nullable().optional(),
        referenceTo: z.array(z.string()).optional(),
        picklistValues: z
            .array(
                z.object({
                    value: z.string(),
                    label: z.string().nullable().optional(),
                    active: z.boolean().optional(),
                }),
            )
            .optional(),
        // Set once trimmed, so a stored field reads the same again
        picklistCount: z.number().optional(),
    })
    .transform(({ picklistValues = [], picklistCount, ...field }) => {
        const active = picklistValues.filter(
            ({ active: isActive }) => isActive !== false,
        );
        return {
            ...field,
            picklistValues: active.slice(0, MAX_LISTED_VALUES),
            picklistCount: picklistCount ?? active.length,
        };
    });

const describeSchema = z.object({
    name: z.string(),
    fields: z.array(describeFieldSchema),
});

type DescribeField = z.infer<typeof describeFieldSchema>;

/** API names: letters, digits and single underscores, custom ones ending in __c. */
const FIELD_NAME = /^[A-Za-z][A-Za-z0-9_]{0,79}$/;

const MAX_SCANNED_FIELDS = 400;

/** Fields the declared ones already read. */
const DECLARED_API_NAMES = new Set(['Id', 'CreatedDate']);

/** Lookups whose target always has a Name field, so `Owner.Name` reads. */
const NAMED_OBJECTS = new Set([
    'Account',
    'Campaign',
    'Contact',
    'Contract',
    'Group',
    'Lead',
    'Opportunity',
    'Pricebook2',
    'RecordType',
    'User',
]);

/** Bookkeeping fields people rarely read; scanned, but start hidden. */
const SYSTEM_FIELDS = new Set([
    'IsDeleted',
    'MasterRecordId',
    'CreatedById',
    'LastModifiedById',
    'SystemModstamp',
    'LastActivityDate',
    'LastViewedDate',
    'LastReferencedDate',
    'Jigsaw',
    'JigsawCompanyId',
    'JigsawContactId',
    'PhotoUrl',
    'CleanStatus',
    'ConnectionReceivedId',
    'ConnectionSentId',
]);

/** Minimums and maximums, and system fields, start hidden from the field list. */
export const isSalesforceSystemField = (apiName: string) => {
    if (/^(MIN|MAX)\(/.test(apiName)) return true;
    const field = apiName.replace(/^[A-Z_]+\((.*)\)$/, '$1').split('.')[0];
    return SYSTEM_FIELDS.has(field) || SYSTEM_FIELDS.has(`${field}Id`);
};

const RESERVED_NAMES = new Set([
    // Every object's explore has the same declared fields
    ...SALESFORCE_OPPORTUNITIES_EXPLORE.dimensions.map(({ name }) => name),
    ...SALESFORCE_OPPORTUNITIES_EXPLORE.metrics.map(({ name }) => name),
]);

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

const describeValues = (field: DescribeField) => {
    const listed = field.picklistValues;
    if (listed.length === 0) return '';
    const more = field.picklistCount - listed.length;
    return `Values: ${listed
        .map(({ value, label }) =>
            label && label !== value ? `${value} (${label})` : value,
        )
        .join(', ')}${more > 0 ? ` and ${more} more` : ''}.`;
};

/** A scanned field's description, with its API name moved to the AI hint. */
const describe = (
    field: DescribeField,
    extra = '',
): Pick<LiveModelDimension, 'description' | 'aiHint'> => {
    const values = describeValues(field);
    return {
        description: [
            field.inlineHelpText?.trim() ||
                `The ${field.label} field in Salesforce.`,
            values,
            extra,
        ]
            .filter(Boolean)
            .join(' '),
        aiHint: [
            `Salesforce API name: ${field.name}.`,
            values
                ? `Picklist values are listed as value (label), up to ${MAX_LISTED_VALUES} active ones.`
                : '',
        ]
            .filter(Boolean)
            .join(' '),
    };
};

/** A column a describe adds and the dimension over it, before its key is set. */
type ScannedDimension = {
    column: Omit<LiveCatalogColumn, 'key' | 'grain'>;
    /** The grain Salesforce groups it by, of a day dimension: itself when `day` is absent. */
    grain?: { day?: ScannedDimension; grain: TimeFrames };
    field: Omit<LiveModelDimension, 'column'>;
};

/** A column a describe adds and the metric over it, before its key is set. */
type ScannedMetric = {
    column: Omit<LiveCatalogColumn, 'key'>;
    field: Omit<LiveModelMetric, 'column'>;
};

/** A dimension of the field itself, filtered only when Salesforce can. */
const toFieldDimension = (
    field: DescribeField,
    type: DimensionType,
    operators: FilterOperator[],
): ScannedDimension => ({
    column: {
        vendorKey: field.name,
        type,
        filterOperators: field.filterable === false ? [] : operators,
    },
    field: { name: toName(field.name), label: field.label, ...describe(field) },
});

const toDimensions = (field: DescribeField): ScannedDimension[] => {
    const { name: apiName, label, type } = field;
    switch (type) {
        case 'string':
        case 'email':
        case 'phone':
        case 'url':
        case 'combobox':
            return field.groupable
                ? [
                      toFieldDimension(
                          field,
                          DimensionType.STRING,
                          SALESFORCE_TEXT_FILTERS,
                      ),
                  ]
                : [];
        case 'picklist':
        case 'id':
            return field.groupable
                ? [
                      toFieldDimension(
                          field,
                          DimensionType.STRING,
                          SALESFORCE_CHOICE_FILTERS,
                      ),
                  ]
                : [];
        case 'reference': {
            const ids = field.groupable
                ? [
                      toFieldDimension(
                          field,
                          DimensionType.STRING,
                          SALESFORCE_CHOICE_FILTERS,
                      ),
                  ]
                : [];
            const { relationshipName, referenceTo = [] } = field;
            const isNamed =
                relationshipName &&
                FIELD_NAME.test(relationshipName) &&
                referenceTo.length > 0 &&
                referenceTo.every((target) => NAMED_OBJECTS.has(target));
            if (!isNamed) return ids;
            return [
                ...ids,
                {
                    column: {
                        vendorKey: `${relationshipName}.Name`,
                        type: DimensionType.STRING,
                        filterOperators: SALESFORCE_TEXT_FILTERS,
                    },
                    field: {
                        name: toName(relationshipName, 'name'),
                        label: `${label.replace(/ ID$/, '')} name`,
                        description: `Name of the ${referenceTo.join(
                            ' or ',
                        )} in ${field.label}.`,
                        aiHint: 'Read through the lookup relationship.',
                    },
                },
            ];
        }
        case 'boolean':
            return field.groupable
                ? [
                      toFieldDimension(
                          field,
                          DimensionType.BOOLEAN,
                          SALESFORCE_BOOLEAN_FILTERS,
                      ),
                  ]
                : [];
        case 'int':
            return field.groupable
                ? [
                      toFieldDimension(
                          field,
                          DimensionType.NUMBER,
                          SALESFORCE_NUMBER_FILTERS,
                      ),
                  ]
                : [];
        case 'date':
        case 'datetime': {
            // Date and time fields can't be grouped as they are, only by day
            const isDatetime = type === 'datetime';
            if (field.calculated || (!isDatetime && !field.groupable)) {
                return [];
            }
            const day: ScannedDimension = {
                column: {
                    vendorKey: isDatetime ? `DAY_ONLY(${apiName})` : apiName,
                    type: DimensionType.DATE,
                    filterOperators:
                        field.filterable === false
                            ? []
                            : SALESFORCE_DATE_FILTERS,
                },
                // The day is its own finest grain, grouped with the coarser ones
                grain: { grain: TimeFrames.DAY },
                field: {
                    name: toName(apiName),
                    label,
                    ...describe(
                        field,
                        isDatetime ? 'Shown as the day, in UTC.' : '',
                    ),
                },
            };
            return [
                day,
                ...GRAINS.map(
                    ({
                        suffix,
                        fn,
                        label: grainLabel,
                        grain,
                    }): ScannedDimension => ({
                        column: {
                            vendorKey: `${fn}(${apiName})`,
                            type: DimensionType.DATE,
                            filterOperators: [],
                        },
                        grain: { day, grain },
                        field: {
                            name: toName(apiName, suffix),
                            label: `${label} ${grainLabel}`,
                            description: `${label} by ${grainLabel}, shown as the period's first day, in UTC.`,
                            aiHint: GRAIN_AI_HINT,
                        },
                    }),
                ),
            ];
        }
        default:
            return [];
    }
};

const AGGREGATES = [
    { fn: 'SUM', suffix: 'sum', type: MetricType.SUM, label: 'Total' },
    { fn: 'AVG', suffix: 'avg', type: MetricType.AVERAGE, label: 'Average' },
    { fn: 'MIN', suffix: 'min', type: MetricType.MIN, label: 'Lowest' },
    { fn: 'MAX', suffix: 'max', type: MetricType.MAX, label: 'Highest' },
] as const;

const NUMERIC_TYPES = new Set(['int', 'double', 'currency', 'percent']);

const toMetrics = (field: DescribeField): ScannedMetric[] =>
    NUMERIC_TYPES.has(field.type) && field.aggregatable
        ? AGGREGATES.filter(
              // A total of percentages means nothing
              ({ fn }) => !(fn === 'SUM' && field.type === 'percent'),
          ).map(({ fn, suffix, type, label }) => ({
              column: {
                  vendorKey: `${fn}(${field.name})`,
                  type: DimensionType.NUMBER,
                  filterOperators: SALESFORCE_METRIC_FILTERS,
              },
              field: {
                  name: toName(field.name, suffix),
                  label: `${label} ${field.label}`,
                  description: `${label} ${field.label} of the matching records.`,
                  aiHint: `Computed by Salesforce (${fn}); sum is not offered for percent fields.`,
                  type,
              },
          }))
        : [];

/** System fields, and minimums and maximums, start off. */
const toOnByDefault = (vendorKey: string) =>
    isSalesforceSystemField(vendorKey) ? { onByDefault: false } : {};

/**
 * The columns an object's describe adds, with the fields over them: a
 * dimension per field Salesforce can group by, day/month/quarter/year for
 * dates, the name behind each lookup, and sum/average/min/max for numbers.
 * Fields it can't group (long text, multi-select picklists, decimals) are
 * left out of dimensions so every dimension works with metrics too. Column
 * keys come from the vendor keys, after the `taken` ones. An unreadable
 * describe adds nothing.
 */
export const toSalesforceFieldColumns = (
    describeBody: unknown,
    taken: Iterable<string>,
): {
    columns: LiveCatalogColumn[];
    dimensions: LiveModelDimension[];
    metrics: LiveModelMetric[];
} => {
    const parsed = describeSchema.safeParse(describeBody);
    if (!parsed.success) {
        return { columns: [], dimensions: [], metrics: [] };
    }
    const fields = parsed.data.fields.filter(
        ({ name, deprecatedAndHidden }) =>
            !deprecatedAndHidden &&
            FIELD_NAME.test(name) &&
            !DECLARED_API_NAMES.has(name),
    );
    const people = [
        ...fields.filter(({ name }) => !isSalesforceSystemField(name)),
        ...fields.filter(({ name }) => isSalesforceSystemField(name)),
    ];
    const dimensions = people
        .flatMap(toDimensions)
        .slice(0, MAX_SCANNED_FIELDS);
    const metrics = people
        .flatMap(toMetrics)
        .slice(0, Math.max(0, MAX_SCANNED_FIELDS - dimensions.length));
    const keys = toUniqueLiveColumnKeys(
        [...dimensions, ...metrics].map(
            ({ column: { vendorKey } }) => vendorKey,
        ),
        taken,
    );
    const metricKeys = keys.slice(dimensions.length);
    return {
        columns: [
            ...dimensions.map(({ column: scanned, grain }, index) =>
                column({
                    ...scanned,
                    key: keys[index],
                    ...(grain
                        ? {
                              grain: {
                                  column: grain.day
                                      ? keys[dimensions.indexOf(grain.day)]
                                      : keys[index],
                                  grain: grain.grain,
                              },
                          }
                        : {}),
                }),
            ),
            ...metrics.map(({ column: scanned }, index) =>
                column({ ...scanned, key: metricKeys[index] }),
            ),
        ],
        dimensions: dimensions.map(({ column: scanned, field }, index) => ({
            ...field,
            column: keys[index],
            ...toOnByDefault(scanned.vendorKey),
        })),
        metrics: metrics.map(({ column: scanned, field }, index) => ({
            ...field,
            column: metricKeys[index],
            ...toOnByDefault(scanned.vendorKey),
        })),
    };
};

/**
 * The explore with the fields its object's describe lists after its own
 * (see `toSalesforceFieldColumns`); system fields start off.
 */
export const withSalesforceFields = <D extends LiveExploreDefinition>(
    definition: D,
    describeBody: unknown,
): D => {
    const { columns, dimensions, metrics } = toSalesforceFieldColumns(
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
        { ...toSalesforceRecordsTable(table), columns },
        {
            name: definition.name,
            table,
            label: definition.label,
            description: definition.description,
            dimensions,
            metrics,
        },
    );
    return {
        ...definition,
        dimensions: [...definition.dimensions, ...scanned.dimensions],
        metrics: [...definition.metrics, ...scanned.metrics],
    };
};

/** An object's table and default model, with the columns and fields its describe adds. */
const withSalesforceDescribe = (
    table: LiveCatalogTable,
    model: LiveDefaultModel,
    describeBody: unknown,
) => {
    const scanned = toSalesforceFieldColumns(
        describeBody,
        table.columns.map(({ key }) => key),
    );
    return {
        columns: scanned.columns,
        table: { ...table, columns: [...table.columns, ...scanned.columns] },
        model: {
            ...model,
            dimensions: [...model.dimensions, ...scanned.dimensions],
            metrics: [...model.metrics, ...scanned.metrics],
        },
    };
};

/** An object of the org, as `/sobjects` lists it. */
const sobjectSchema = z.object({
    name: z.string(),
    label: z.string().nullable().optional(),
    labelPlural: z.string().nullable().optional(),
    custom: z.boolean().optional(),
    queryable: z.boolean().optional(),
    retrieveable: z.boolean().optional(),
    deprecatedAndHidden: z.boolean().optional(),
    customSetting: z.boolean().optional(),
});

const sobjectsSchema = z.object({ sobjects: z.array(sobjectSchema) });

/** An object a Refresh offers as an explore, as it stores it. */
const discoveredObjectSchema = z.object({
    name: z.string().refine(isSalesforceDiscoverableObject),
    label: z.string(),
    custom: z.boolean(),
});

type SalesforceDiscoveredObject = z.infer<typeof discoveredObjectSchema>;

/** Objects a Refresh offers, each one describe call. */
export const SALESFORCE_MAX_DISCOVERED_OBJECTS = 50;

/** Describes in flight at once, so a Refresh doesn't burst the org. */
const DESCRIBE_CONCURRENCY = 5;

/** The share of the org's daily API calls a Refresh leaves for queries. */
const DAILY_CALLS_RESERVE = 0.1;

const limitsSchema = z.object({
    DailyApiRequests: z.object({ Max: z.number(), Remaining: z.number() }),
});

/**
 * The org's objects worth offering: the listed standard ones, then custom
 * objects by label, each one the user can query and Salesforce doesn't
 * hide. Custom settings and system objects (history, share, feed, events)
 * are left out, and so are the declared objects. At most
 * SALESFORCE_MAX_DISCOVERED_OBJECTS.
 */
export const pickSalesforceDiscoveredObjects = (
    sobjects: z.infer<typeof sobjectSchema>[],
): SalesforceDiscoveredObject[] => {
    const offered = sobjects.flatMap(
        ({
            name,
            label,
            labelPlural,
            custom,
            queryable,
            retrieveable,
            deprecatedAndHidden,
            customSetting,
        }): SalesforceDiscoveredObject[] =>
            queryable &&
            retrieveable !== false &&
            !deprecatedAndHidden &&
            !customSetting &&
            isSalesforceDiscoverableObject(name)
                ? [
                      {
                          name,
                          label: labelPlural?.trim() || label?.trim() || name,
                          custom: custom === true,
                      },
                  ]
                : [],
    );
    const rank = (name: string) =>
        SALESFORCE_DISCOVERABLE_OBJECTS.findIndex((object) => object === name);
    return [
        ...offered
            .filter(({ custom }) => !custom)
            .sort((a, b) => rank(a.name) - rank(b.name)),
        ...offered
            .filter(({ custom }) => custom)
            .sort((a, b) => a.label.localeCompare(b.label)),
    ].slice(0, SALESFORCE_MAX_DISCOVERED_OBJECTS);
};

/**
 * Describes objects a few at a time. An object the user can't read is left
 * out, with its error in `denied`; any other failure, such as a throttled
 * call, fails the scan.
 */
const describeObjects = async (
    runtime: LiveRuntime,
    names: readonly string[],
): Promise<{ described: Record<string, unknown>; denied: unknown[] }> => {
    const described: [string, unknown][] = [];
    const denied: unknown[] = [];
    for (let start = 0; start < names.length; start += DESCRIBE_CONCURRENCY) {
        const batch = names.slice(start, start + DESCRIBE_CONCURRENCY);
        // eslint-disable-next-line no-await-in-loop
        const results = await Promise.allSettled(
            batch.map((object) =>
                runtime.fetch(
                    {
                        method: 'GET',
                        path: getSalesforceDescribePath(object),
                        body: undefined,
                    },
                    z.unknown(),
                ),
            ),
        );
        const [unexpected] = results.flatMap((result) =>
            result.status === 'rejected' &&
            !(result.reason instanceof SalesforceObjectAccessError)
                ? [result.reason as unknown]
                : [],
        );
        if (unexpected !== undefined) {
            throw unexpected;
        }
        results.forEach((result, index) => {
            if (result.status === 'fulfilled') {
                described.push([batch[index], result.value]);
            } else {
                denied.push(result.reason);
            }
        });
    }
    return { described: Object.fromEntries(described), denied };
};

/**
 * Whether the org has the calls to describe `count` objects and still keep
 * DAILY_CALLS_RESERVE of its day for queries. A user who can't read the
 * limits doesn't stop the Refresh.
 */
const hasCallsFor = async (
    runtime: LiveRuntime,
    count: number,
): Promise<boolean> => {
    try {
        const { DailyApiRequests } = await runtime.fetch(
            { method: 'GET', path: SALESFORCE_LIMITS_PATH, body: undefined },
            limitsSchema,
        );
        return (
            DailyApiRequests.Remaining - count >=
            DailyApiRequests.Max * DAILY_CALLS_RESERVE
        );
    } catch (error) {
        if (error instanceof SalesforceObjectAccessError) return true;
        throw error;
    }
};

type SalesforcePreviousScan = {
    objects?: Record<string, unknown>;
    discovered?: readonly (SalesforceDiscoveredObject | undefined)[];
} | null;

/**
 * The objects a Refresh offers besides the declared ones, with their
 * describes: one call to list them, one to check the org's daily calls,
 * then one per object. When the org is short of calls, or the user can't
 * list objects, it keeps the objects the last Refresh found, none before.
 */
const scanSalesforceDiscoveredObjects = async (
    runtime: LiveRuntime,
    previous: SalesforcePreviousScan,
): Promise<{
    discovered: SalesforceDiscoveredObject[];
    describes: Record<string, unknown>;
}> => {
    const keepPrevious = () => {
        const kept = (previous?.discovered ?? []).flatMap((object) =>
            object && previous?.objects?.[object.name] !== undefined
                ? [object]
                : [],
        );
        return {
            discovered: kept,
            describes: Object.fromEntries(
                kept.map(({ name }) => [name, previous?.objects?.[name]]),
            ),
        };
    };
    let sobjects: z.infer<typeof sobjectSchema>[];
    try {
        ({ sobjects } = await runtime.fetch(
            { method: 'GET', path: SALESFORCE_SOBJECTS_PATH, body: undefined },
            sobjectsSchema,
        ));
    } catch (error) {
        if (error instanceof SalesforceObjectAccessError) return keepPrevious();
        throw error;
    }
    const offered = pickSalesforceDiscoveredObjects(sobjects);
    if (offered.length === 0) {
        return { discovered: [], describes: {} };
    }
    if (!(await hasCallsFor(runtime, offered.length))) {
        return keepPrevious();
    }
    const { described } = await describeObjects(
        runtime,
        offered.map(({ name }) => name),
    );
    return {
        // An object the user can't describe is left out
        discovered: offered.filter(({ name }) =>
            Object.hasOwn(described, name),
        ),
        describes: described,
    };
};

/**
 * Reads each declared object's describe, whose fields become its explore's
 * fields, then the objects a Refresh offers besides them. A declared object
 * the signed-in user can't read keeps its declared fields; any other
 * failed call, such as a throttled one, fails the scan so the last good
 * scan stays.
 */
export const scanSalesforceDescribe = async ({
    runtime,
    previous,
}: {
    runtime: LiveRuntime;
    previous: SalesforcePreviousScan;
}): Promise<unknown> => {
    const { described: declared, denied } = await describeObjects(
        runtime,
        SALESFORCE_OBJECTS,
    );
    if (Object.keys(declared).length === 0) {
        throw denied[0];
    }
    const { discovered, describes } = await scanSalesforceDiscoveredObjects(
        runtime,
        previous,
    );
    return {
        objects: { ...declared, ...describes },
        discovered,
    };
};

/** An explore name from an API name: `CampaignMember` reads `campaign_member`. */
const toDiscoveredExploreName = (apiName: string) =>
    toLiveModelName(apiName.replace(/([a-z0-9])([A-Z])/g, '$1_$2'));

/**
 * A discovered object's table and default model: the columns every record
 * has, then one per field its describe lists. The model starts off, so an
 * admin turns on the objects people need.
 */
export const toSalesforceDiscoveredTable = (
    { name, label, custom }: SalesforceDiscoveredObject,
    describeBody: unknown,
) => {
    const tableName = toDiscoveredExploreName(name);
    return withSalesforceDescribe(
        toSalesforceRecordsTable(tableName, name),
        {
            ...toSalesforceRecordsModel({
                name: tableName,
                label,
                description: `${label} in Salesforce${
                    custom ? ' (a custom object)' : ''
                }, one row per record, with their fields.`,
            }),
            onByDefault: false,
        },
        describeBody,
    );
};

/** A discovered object's explore: its default model over its table. */
export const toSalesforceDiscoveredExplore = (
    object: SalesforceDiscoveredObject,
    describeBody: unknown,
): LiveExploreDefinition => {
    const { table, model } = toSalesforceDiscoveredTable(object, describeBody);
    return buildLiveExploreDefinition(table, model);
};

export const salesforceModel: LiveModel<ApiConnectorType.SALESFORCE> =
    defineLiveCatalogModel({
        catalog: SALESFORCE_CATALOG,
        models: SALESFORCE_MODELS,
        // Every object's table gets the fields the org has, and each
        // discovered object adds a table
        scan: scanSalesforceDescribe,
        metadata: z.object({
            objects: z.record(
                z.string(),
                describeSchema.optional().catch(undefined),
            ),
            // None before discovery
            discovered: z
                .array(discoveredObjectSchema.optional().catch(undefined))
                .optional()
                .catch(undefined),
        }),
        extend: ({ objects, discovered = [] }) => {
            const declared = SALESFORCE_MODELS.map((model) =>
                withSalesforceDescribe(
                    toSalesforceRecordsTable(model.table),
                    model,
                    readSalesforceDescribe(
                        objects,
                        toSalesforceObject(model.name),
                    ),
                ),
            );
            const found = discovered.flatMap((object) => {
                const describeBody = object
                    ? readSalesforceDescribe(objects, object.name)
                    : undefined;
                return object && describeBody
                    ? [toSalesforceDiscoveredTable(object, describeBody)]
                    : [];
            });
            return {
                catalog: {
                    columns: Object.fromEntries(
                        declared.map(({ table, columns }) => [
                            table.name,
                            columns,
                        ]),
                    ),
                    tables: found.map(({ table }) => table),
                },
                fields: Object.fromEntries(
                    declared.map(({ table, model }) => [
                        model.name,
                        pickLiveFields(
                            buildLiveExploreDefinition(table, model),
                        ),
                    ]),
                ),
                explores: found.map(({ table, model }) =>
                    buildLiveExploreDefinition(table, model),
                ),
            };
        },
    });
