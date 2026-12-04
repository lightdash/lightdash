import {
    DimensionType,
    FilterOperator,
    TimeFrames,
    withHydraDefaults,
    type ApiConnectorType,
    type HydraApiSource,
} from '@lightdash/common';
import {
    ADDITIVE,
    column,
    defineLiveCatalog,
    NON_ADDITIVE,
    toLiveModelName,
    toUniqueLiveColumnKeys,
    type LiveCatalogTable,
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

/** The tables every Hydra source has: events and users. */
export const HYDRA_TABLES: LiveCatalogTable[] = [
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
];

const COLUMN_TYPES: Record<string, DimensionType> = {
    number: DimensionType.NUMBER,
    date: DimensionType.DATE,
    boolean: DimensionType.BOOLEAN,
};

type HydraListedObject = HydraObjects['objects'][number];

/**
 * One workspace object's table, keyed by the object's id: every field as a
 * column, filtered by value when it is text, and a count of records.
 */
export const toHydraObjectTable = (
    object: HydraListedObject,
): LiveCatalogTable => {
    // The count comes first, so a field named like it gets the suffix
    const [countKey, ...fieldKeys] = toUniqueLiveColumnKeys([
        HYDRA_RECORD_COUNT,
        ...object.fields.map(({ id }) => id),
    ]);
    return {
        name: toLiveModelName(object.id),
        apiName: object.id,
        label: object.label,
        description: `Records of the ${object.label} object in Hydra's test workspace.`,
        maxDimensions: null,
        maxMetrics: null,
        dateRange: null,
        incompatible: [],
        columns: [
            ...object.fields.map((field, index) =>
                column({
                    key: fieldKeys[index],
                    vendorKey: field.id,
                    label: field.label,
                    system: field.system || undefined,
                    type: COLUMN_TYPES[field.type] ?? DimensionType.STRING,
                    filterOperators:
                        field.type === 'string' ? HYDRA_STRING_FILTERS : [],
                }),
            ),
            // Reports can't filter on totals
            column({
                key: countKey,
                vendorKey: HYDRA_RECORD_COUNT,
                label: 'Records',
                description: 'Number of records.',
                type: DimensionType.NUMBER,
                filterOperators: [],
                regroup: ADDITIVE,
            }),
        ],
    };
};

/** The workspace's objects, as the source's settings state them. */
export const readHydraObjects = async ({
    settings,
}: {
    settings: HydraApiSource;
}): Promise<HydraObjects> =>
    listHydraObjects(withHydraDefaults(settings).objects);

/** What Hydra's report API offers: events and users, then each workspace object a Refresh finds. */
export const hydraCatalog = defineLiveCatalog<
    ApiConnectorType.HYDRA,
    HydraObjects
>({
    kind: 'reports',
    tables: HYDRA_TABLES,
    scan: readHydraObjects,
    metadata: hydraObjectsSchema,
    extend: ({ objects }) => ({ tables: objects.map(toHydraObjectTable) }),
});
