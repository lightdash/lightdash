import {
    DimensionType,
    FilterOperator,
    getSalesforceDescribePath,
    SALESFORCE_DISCOVERABLE_OBJECTS,
    SALESFORCE_LIMITS_PATH,
    SALESFORCE_OBJECTS,
    SALESFORCE_SOBJECTS_PATH,
    TimeFrames,
    type ApiConnectorType,
} from '@lightdash/common';
import { z } from 'zod';
import {
    ADDITIVE,
    column,
    defineLiveCatalog,
    toLiveModelName,
    toUniqueLiveColumnKeys,
    type LiveCatalogColumn,
    type LiveCatalogTable,
    type LiveRuntime,
} from '../../sdk';
import {
    isSalesforceDiscoverableObject,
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
    { fn: 'CALENDAR_MONTH', grain: TimeFrames.MONTH },
    { fn: 'CALENDAR_QUARTER', grain: TimeFrames.QUARTER },
    { fn: 'CALENDAR_YEAR', grain: TimeFrames.YEAR },
] as const;

/** The columns every object's table has: the record's ID, when it was created, and Salesforce's count. */
export const SALESFORCE_RECORD_COLUMNS = [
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
    columns: SALESFORCE_RECORD_COLUMNS,
});

/** The declared objects' tables: opportunities, accounts, leads and contacts. */
export const SALESFORCE_TABLES: LiveCatalogTable[] = [
    'opportunities',
    'accounts',
    'leads',
    'contacts',
].map((name) => toSalesforceRecordsTable(name));

/** One object's describe from a scan; anything else reads as none. */
const readSalesforceDescribe = (scanned: unknown, object: string): unknown =>
    scanned !== null &&
    typeof scanned === 'object' &&
    Object.hasOwn(scanned, object)
        ? (scanned as Record<string, unknown>)[object]
        : undefined;

/** Picklist values a Refresh stores of a field, its first active ones. */
export const SALESFORCE_MAX_LISTED_VALUES = 25;

/**
 * A describe's field, keeping only its first SALESFORCE_MAX_LISTED_VALUES active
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
            picklistValues: active.slice(0, SALESFORCE_MAX_LISTED_VALUES),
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

/**
 * Whether a column reads one of Salesforce's bookkeeping fields, itself,
 * through a function or through its lookup.
 */
export const isSalesforceSystemColumn = (vendorKey: string) => {
    const field = vendorKey.replace(/^[A-Z_]+\((.*)\)$/, '$1').split('.')[0];
    return SYSTEM_FIELDS.has(field) || SYSTEM_FIELDS.has(`${field}Id`);
};

/** A column a describe adds, before its key is set. */
type ScannedColumn = {
    column: Omit<LiveCatalogColumn, 'key' | 'grain'>;
    /** The grain Salesforce groups it by, of a day column: itself when `day` is absent. */
    grain?: { day?: ScannedColumn; grain: TimeFrames };
};

/** What Salesforce states of a field, on every column that reads it. */
const toFieldFacts = ({ label, type }: DescribeField) => ({
    label,
    vendorType: type,
});

/**
 * What Salesforce states of a field, on the column of the field itself:
 * also its help text, and its listed picklist values with their labels
 * and how many it has.
 */
const toOwnFieldFacts = (field: DescribeField) => {
    const help = field.inlineHelpText?.trim();
    const listed = field.picklistValues;
    return {
        ...toFieldFacts(field),
        ...(help ? { description: help } : {}),
        ...(listed.length > 0
            ? {
                  options: listed.map(({ value, label }) => ({
                      value,
                      label: label || value,
                  })),
                  // A Refresh stores only the first values, so there can be more
                  facts: {
                      picklistCount: field.picklistCount,
                  },
              }
            : {}),
    };
};

/** A column of the field itself, filtered only when Salesforce can. */
const toFieldColumn = (
    field: DescribeField,
    type: DimensionType,
    operators: FilterOperator[],
): ScannedColumn => ({
    column: {
        vendorKey: field.name,
        ...toOwnFieldFacts(field),
        type,
        filterOperators: field.filterable === false ? [] : operators,
    },
});

const toDimensionColumns = (field: DescribeField): ScannedColumn[] => {
    const { name: apiName, type } = field;
    switch (type) {
        case 'string':
        case 'email':
        case 'phone':
        case 'url':
        case 'combobox':
            return field.groupable
                ? [
                      toFieldColumn(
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
                      toFieldColumn(
                          field,
                          DimensionType.STRING,
                          SALESFORCE_CHOICE_FILTERS,
                      ),
                  ]
                : [];
        case 'reference': {
            const ids = field.groupable
                ? [
                      toFieldColumn(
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
                        ...toFieldFacts(field),
                        facts: { referenceTo: referenceTo.join(',') },
                        type: DimensionType.STRING,
                        filterOperators: SALESFORCE_TEXT_FILTERS,
                    },
                },
            ];
        }
        case 'boolean':
            return field.groupable
                ? [
                      toFieldColumn(
                          field,
                          DimensionType.BOOLEAN,
                          SALESFORCE_BOOLEAN_FILTERS,
                      ),
                  ]
                : [];
        case 'int':
            return field.groupable
                ? [
                      toFieldColumn(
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
            const day: ScannedColumn = {
                column: {
                    vendorKey: isDatetime ? `DAY_ONLY(${apiName})` : apiName,
                    ...toOwnFieldFacts(field),
                    type: DimensionType.DATE,
                    filterOperators:
                        field.filterable === false
                            ? []
                            : SALESFORCE_DATE_FILTERS,
                },
                // The day is its own finest grain, grouped with the coarser ones
                grain: { grain: TimeFrames.DAY },
            };
            return [
                day,
                ...GRAINS.map(({ fn, grain }): ScannedColumn => ({
                    column: {
                        vendorKey: `${fn}(${apiName})`,
                        ...toFieldFacts(field),
                        type: DimensionType.DATE,
                        filterOperators: [],
                    },
                    grain: { day, grain },
                })),
            ];
        }
        default:
            return [];
    }
};

const AGGREGATES = ['SUM', 'AVG', 'MIN', 'MAX'] as const;

const NUMERIC_TYPES = new Set(['int', 'double', 'currency', 'percent']);

const toMetricColumns = (field: DescribeField): ScannedColumn[] =>
    NUMERIC_TYPES.has(field.type) && field.aggregatable
        ? AGGREGATES.filter(
              // A total of percentages means nothing
              (fn) => !(fn === 'SUM' && field.type === 'percent'),
          ).map((fn) => ({
              column: {
                  vendorKey: `${fn}(${field.name})`,
                  ...toFieldFacts(field),
                  type: DimensionType.NUMBER,
                  filterOperators: SALESFORCE_METRIC_FILTERS,
              },
          }))
        : [];

/**
 * The columns an object's describe adds: one per field Salesforce can group
 * by, day/month/quarter/year for dates, the name behind each lookup, then
 * sum/average/min/max for numbers. Fields it can't group (long text,
 * multi-select picklists, decimals) get no column to group by, so every
 * one of those works with the totals too. Each carries what Salesforce
 * states of its field. Column keys come from the vendor keys, after the
 * `taken` ones. An unreadable describe adds nothing.
 */
export const toSalesforceFieldColumns = (
    describeBody: unknown,
    taken: Iterable<string>,
): LiveCatalogColumn[] => {
    const parsed = describeSchema.safeParse(describeBody);
    if (!parsed.success) {
        return [];
    }
    const fields = parsed.data.fields.filter(
        ({ name, deprecatedAndHidden }) =>
            !deprecatedAndHidden &&
            FIELD_NAME.test(name) &&
            !DECLARED_API_NAMES.has(name),
    );
    const people = [
        ...fields.filter(({ name }) => !isSalesforceSystemColumn(name)),
        ...fields.filter(({ name }) => isSalesforceSystemColumn(name)),
    ];
    const dimensions = people
        .flatMap(toDimensionColumns)
        .slice(0, MAX_SCANNED_FIELDS);
    const metrics = people
        .flatMap(toMetricColumns)
        .slice(0, Math.max(0, MAX_SCANNED_FIELDS - dimensions.length));
    const scanned = [...dimensions, ...metrics];
    const keys = toUniqueLiveColumnKeys(
        scanned.map(({ column: { vendorKey } }) => vendorKey),
        taken,
    );
    return scanned.map(({ column: stated, grain }, index) =>
        column({
            ...stated,
            key: keys[index],
            ...(isSalesforceSystemColumn(stated.vendorKey)
                ? { system: true }
                : {}),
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
    );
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
const scanSalesforceDescribe = async ({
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

/** A table name from an API name: `CampaignMember` reads `campaign_member`. */
const toDiscoveredTableName = (apiName: string) =>
    toLiveModelName(apiName.replace(/([a-z0-9])([A-Z])/g, '$1_$2'));

/**
 * A discovered object's table: the columns every record has, then the ones
 * its describe adds, with the object's plural label and whether it is a
 * custom object.
 */
const toSalesforceDiscoveredTable = (
    { name, label, custom }: SalesforceDiscoveredObject,
    describeBody: unknown,
): LiveCatalogTable => {
    const table = toSalesforceRecordsTable(toDiscoveredTableName(name), name);
    return {
        ...table,
        label,
        facts: { custom },
        columns: [
            ...table.columns,
            ...toSalesforceFieldColumns(
                describeBody,
                table.columns.map(({ key }) => key),
            ),
        ],
    };
};

const salesforceMetadataSchema = z.object({
    objects: z.record(z.string(), describeSchema.optional().catch(undefined)),
    // None before discovery
    discovered: z
        .array(discoveredObjectSchema.optional().catch(undefined))
        .optional()
        .catch(undefined),
});

/**
 * What Salesforce offers: each declared object's records, with the columns
 * the org's fields add, then a table per object a Refresh finds.
 */
export const salesforceCatalog = defineLiveCatalog<
    ApiConnectorType.SALESFORCE,
    z.infer<typeof salesforceMetadataSchema>
>({
    kind: 'records',
    tables: SALESFORCE_TABLES,
    scan: scanSalesforceDescribe,
    metadata: salesforceMetadataSchema,
    extend: ({ objects, discovered = [] }) => ({
        columns: Object.fromEntries(
            SALESFORCE_TABLES.map((table) => [
                table.name,
                toSalesforceFieldColumns(
                    readSalesforceDescribe(
                        objects,
                        toSalesforceObject(table.name),
                    ),
                    table.columns.map(({ key }) => key),
                ),
            ]),
        ),
        tables: discovered.flatMap((object) => {
            const describeBody = object
                ? readSalesforceDescribe(objects, object.name)
                : undefined;
            return object && describeBody
                ? [toSalesforceDiscoveredTable(object, describeBody)]
                : [];
        }),
    }),
});
