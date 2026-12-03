import {
    ApiConnectorType,
    DimensionType,
    FilterOperator,
    MetricType,
    TimeFrames,
    withHydraDefaults,
    type HydraApiSource,
} from '@lightdash/common';
import {
    ADDITIVE,
    buildLiveExploreDefinition,
    buildLiveExploreDefinitions,
    column,
    defineLiveCatalogModel,
    NON_ADDITIVE,
    toLiveModelName,
    toUniqueLiveColumnKeys,
    type LiveCatalog,
    type LiveCatalogTable,
    type LiveDefaultModel,
    type LiveExploreDefinition,
    type LiveModel,
} from '../../sdk';
import {
    HYDRA_RECORD_COUNT,
    hydraObjectsSchema,
    listHydraObjects,
    type HydraObjects,
} from './objects';

/** Each report filter takes a list of values to keep or drop. */
export const HYDRA_STRING_FILTERS = [
    FilterOperator.EQUALS,
    FilterOperator.NOT_EQUALS,
];

export const HYDRA_DATE_FILTERS = [
    FilterOperator.IN_THE_PAST,
    FilterOperator.IN_THE_CURRENT,
    FilterOperator.IN_BETWEEN,
    FilterOperator.EQUALS,
    FilterOperator.GREATER_THAN,
    FilterOperator.GREATER_THAN_OR_EQUAL,
];

/** What Hydra's report API offers: events and users, then each workspace object a Refresh finds. */
export const HYDRA_CATALOG: LiveCatalog = {
    kind: 'reports',
    tables: [
        {
            name: 'events',
            maxDimensions: null,
            maxMetrics: null,
            dateRange: { column: 'date', defaultDays: 30 },
            incompatible: [],
            columns: [
                column({
                    vendorKey: 'date',
                    type: DimensionType.DATE,
                    filterOperators: HYDRA_DATE_FILTERS,
                    grain: { column: 'date', grain: TimeFrames.DAY },
                }),
                column({
                    vendorKey: 'date_week',
                    type: DimensionType.DATE,
                    filterOperators: [],
                    grain: { column: 'date', grain: TimeFrames.WEEK },
                }),
                column({
                    vendorKey: 'date_month',
                    type: DimensionType.DATE,
                    filterOperators: [],
                    grain: { column: 'date', grain: TimeFrames.MONTH },
                }),
                column({
                    vendorKey: 'event_type',
                    type: DimensionType.STRING,
                    filterOperators: HYDRA_STRING_FILTERS,
                }),
                column({
                    vendorKey: 'user_id',
                    type: DimensionType.STRING,
                    filterOperators: HYDRA_STRING_FILTERS,
                }),
                column({
                    vendorKey: 'country',
                    type: DimensionType.STRING,
                    filterOperators: HYDRA_STRING_FILTERS,
                }),
                column({
                    vendorKey: 'plan',
                    type: DimensionType.STRING,
                    filterOperators: HYDRA_STRING_FILTERS,
                }),
                // Reports can't filter on totals
                column({
                    vendorKey: 'event_count',
                    type: DimensionType.NUMBER,
                    filterOperators: [],
                    regroup: ADDITIVE,
                }),
                column({
                    vendorKey: 'revenue',
                    type: DimensionType.NUMBER,
                    filterOperators: [],
                    regroup: ADDITIVE,
                }),
                column({
                    vendorKey: 'unique_users',
                    type: DimensionType.NUMBER,
                    filterOperators: [],
                    regroup: NON_ADDITIVE,
                }),
            ],
        },
        {
            name: 'users',
            maxDimensions: null,
            maxMetrics: null,
            dateRange: null,
            incompatible: [],
            columns: [
                column({
                    vendorKey: 'user_id',
                    type: DimensionType.STRING,
                    filterOperators: HYDRA_STRING_FILTERS,
                }),
                column({
                    vendorKey: 'plan',
                    type: DimensionType.STRING,
                    filterOperators: HYDRA_STRING_FILTERS,
                }),
                column({
                    vendorKey: 'country',
                    type: DimensionType.STRING,
                    filterOperators: HYDRA_STRING_FILTERS,
                }),
                column({
                    vendorKey: 'signup_date',
                    type: DimensionType.DATE,
                    filterOperators: [],
                }),
                // Reports can't filter on totals
                column({
                    vendorKey: 'user_count',
                    type: DimensionType.NUMBER,
                    filterOperators: [],
                    regroup: ADDITIVE,
                }),
                column({
                    vendorKey: 'seats',
                    type: DimensionType.NUMBER,
                    filterOperators: [],
                    regroup: ADDITIVE,
                }),
            ],
        },
    ],
};

const HYDRA_EVENTS_MODEL: LiveDefaultModel = {
    name: 'events',
    table: 'events',
    label: 'Events',
    description:
        "Sample product events (page views, sign-ups, adds to cart and purchases) over the last 90 days, from Lightdash's Hydra test integration. Dates are in UTC.",
    aiHint: 'Seeded test data. Without a Date filter the query reads the last 30 days. Unique users is a distinct count: summing rows counts a user once per row. Joins Users on User, Plan or Country.',
    dimensions: [
        {
            column: 'date',
            label: 'Date',
            description: 'Day of the event, in UTC.',
            aiHint: 'Without a date filter the query reads the last 30 days.',
        },
        {
            column: 'date_week',
            label: 'Date week',
            description: 'Week of the event, shown as its Monday, in UTC.',
            aiHint: 'Filter Date, not this field, to choose the weeks.',
        },
        {
            column: 'date_month',
            label: 'Date month',
            description: 'Month of the event, shown as its first day, in UTC.',
            aiHint: 'Filter Date, not this field, to choose the months.',
        },
        {
            column: 'event_type',
            label: 'Event type',
            description:
                'Type of event: page_view, sign_up, add_to_cart or purchase.',
        },
        {
            column: 'user_id',
            label: 'User',
            description: 'User who sent the event.',
        },
        {
            column: 'country',
            label: 'Country',
            description: "Two-letter code of the user's country.",
        },
        {
            column: 'plan',
            label: 'Plan',
            description: "User's plan: free, pro or enterprise.",
        },
    ],
    metrics: [
        {
            column: 'event_count',
            label: 'Events',
            type: MetricType.COUNT,
            description: 'Number of events.',
        },
        {
            column: 'revenue',
            label: 'Revenue',
            type: MetricType.SUM,
            description: 'Revenue from purchases, in US dollars.',
        },
        {
            column: 'unique_users',
            label: 'Unique users',
            type: MetricType.COUNT_DISTINCT,
            description: 'Number of distinct users with at least one event.',
            aiHint: 'Distinct count: summing rows counts a user once per row.',
        },
    ],
};

const HYDRA_USERS_MODEL: LiveDefaultModel = {
    name: 'users',
    table: 'users',
    label: 'Users',
    description:
        "Sample users with their plan, country, sign-up date and seats, from Lightdash's Hydra test integration.",
    aiHint: 'Seeded test data. Joins Events on User, Plan or Country.',
    dimensions: [
        {
            column: 'user_id',
            label: 'User',
            description: 'User ID, as events name it.',
        },
        {
            column: 'plan',
            label: 'Plan',
            description: "User's plan: free, pro or enterprise.",
        },
        {
            column: 'country',
            label: 'Country',
            description: "Two-letter code of the user's country.",
        },
        {
            column: 'signup_date',
            label: 'Sign-up date',
            description: 'Day the user signed up, in UTC.',
        },
    ],
    metrics: [
        {
            column: 'user_count',
            label: 'Users',
            type: MetricType.COUNT,
            description: 'Number of users.',
        },
        {
            column: 'seats',
            label: 'Seats',
            type: MetricType.SUM,
            description: 'Number of seats the users pay for.',
        },
    ],
};

/** The default models over the declared tables, events first. */
export const HYDRA_MODELS = [HYDRA_EVENTS_MODEL, HYDRA_USERS_MODEL] as const;

export const [HYDRA_EVENTS_EXPLORE, HYDRA_USERS_EXPLORE] =
    buildLiveExploreDefinitions(HYDRA_CATALOG, HYDRA_MODELS);

export const HYDRA_EXPLORES = [
    HYDRA_EVENTS_EXPLORE,
    HYDRA_USERS_EXPLORE,
] as const;

const DIMENSION_TYPES: Record<string, DimensionType> = {
    number: DimensionType.NUMBER,
    date: DimensionType.DATE,
    boolean: DimensionType.BOOLEAN,
};

/** A field id as a field name: `Amount__c` → `amount__c`. */
const toFieldName = (id: string) => id.toLowerCase();

type HydraListedObject = HydraObjects['objects'][number];

/**
 * One workspace object's catalog table and default model, keyed by the
 * object's id and named by the core: every field as a column, filtered by
 * value when it is text, and a count of records. The model starts off, and
 * the vendor's system fields start hidden.
 */
export const toHydraObjectTable = (
    object: HydraListedObject,
): { table: LiveCatalogTable; model: LiveDefaultModel } => {
    const name = toLiveModelName(object.id);
    // The count comes first, so a field named like it gets the suffix
    const [countKey, ...fieldKeys] = toUniqueLiveColumnKeys([
        HYDRA_RECORD_COUNT,
        ...object.fields.map(({ id }) => id),
    ]);
    return {
        table: {
            name,
            apiName: object.id,
            maxDimensions: null,
            maxMetrics: null,
            dateRange: null,
            incompatible: [],
            columns: [
                ...object.fields.map((field, index) =>
                    column({
                        key: fieldKeys[index],
                        vendorKey: field.id,
                        type:
                            DIMENSION_TYPES[field.type] ?? DimensionType.STRING,
                        filterOperators:
                            field.type === 'string' ? HYDRA_STRING_FILTERS : [],
                    }),
                ),
                // Reports can't filter on totals
                column({
                    key: countKey,
                    vendorKey: HYDRA_RECORD_COUNT,
                    type: DimensionType.NUMBER,
                    filterOperators: [],
                    regroup: ADDITIVE,
                }),
            ],
        },
        model: {
            name,
            table: name,
            onByDefault: false,
            label: object.label,
            description: `Records of the ${object.label} object in Hydra's test workspace.`,
            aiHint: 'Seeded test data from a Hydra workspace object.',
            dimensions: object.fields.map((field, index) => ({
                name: toFieldName(field.id),
                column: fieldKeys[index],
                label: field.label,
                description: `${field.label} of the record.`,
                ...(field.system ? { onByDefault: false } : {}),
            })),
            metrics: [
                {
                    name: HYDRA_RECORD_COUNT,
                    column: countKey,
                    label: 'Records',
                    type: MetricType.COUNT,
                    description: 'Number of records.',
                },
            ],
        },
    };
};

/** One workspace object's explore: its default model over its table. */
export const toHydraObjectExplore = (
    object: HydraListedObject,
): LiveExploreDefinition => {
    const { table, model } = toHydraObjectTable(object);
    return buildLiveExploreDefinition(table, model);
};

/** The workspace's objects, as the source's settings state them. */
export const readHydraObjects = async ({
    settings,
}: {
    settings: HydraApiSource;
}): Promise<HydraObjects> =>
    listHydraObjects(withHydraDefaults(settings).objects);

/** The events and users explores, then one per object the workspace has. */
export const hydraModel: LiveModel<ApiConnectorType.HYDRA> =
    defineLiveCatalogModel({
        catalog: HYDRA_CATALOG,
        models: HYDRA_MODELS,
        scan: readHydraObjects,
        metadata: hydraObjectsSchema,
        extend: ({ objects }) => {
            const scanned = objects.map(toHydraObjectTable);
            return {
                catalog: { tables: scanned.map(({ table }) => table) },
                explores: scanned.map(({ table, model }) =>
                    buildLiveExploreDefinition(table, model),
                ),
            };
        },
    });
