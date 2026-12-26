import {
    AMPLITUDE_PATHS,
    ApiConnectorType,
    DimensionType,
    FilterOperator,
    TimeFrames,
} from '@lightdash/common';
import { z } from 'zod';
import {
    ADDITIVE,
    column,
    defineLiveCatalog,
    NON_ADDITIVE,
    ratio,
    toUniqueLiveColumnKeys,
    type LiveCatalogColumn,
    type LiveCatalogTable,
    type LiveRuntime,
} from '../../sdk';
import {
    AMPLITUDE_CUSTOM_USER_PROPERTY_PREFIX,
    AMPLITUDE_EVENT_PROPERTY_PREFIX,
    AMPLITUDE_PROPERTY_NAME,
} from './api';

export const AMPLITUDE_DATE_FILTERS = [
    FilterOperator.IN_THE_PAST,
    FilterOperator.IN_THE_CURRENT,
    FilterOperator.IN_BETWEEN,
    FilterOperator.EQUALS,
    FilterOperator.GREATER_THAN,
    FilterOperator.GREATER_THAN_OR_EQUAL,
];

/** Segment filters on a property: Amplitude's `is` and `is not`. */
export const AMPLITUDE_PROPERTY_FILTERS = [
    FilterOperator.EQUALS,
    FilterOperator.NOT_EQUALS,
];

/** An event name, or the ordered steps of a funnel. */
export const AMPLITUDE_EVENT_FILTERS = [FilterOperator.EQUALS];

export const AMPLITUDE_NUMBER_FILTERS = [FilterOperator.EQUALS];

/** The day a report reads, and the week and month Amplitude groups it into. */
const DATE_COLUMNS = [
    column({
        vendorKey: 'date',
        type: DimensionType.DATE,
        filterOperators: AMPLITUDE_DATE_FILTERS,
        grain: { column: 'date', grain: TimeFrames.DAY },
    }),
    column({
        vendorKey: 'week',
        type: DimensionType.DATE,
        filterOperators: [],
        grain: { column: 'date', grain: TimeFrames.WEEK },
    }),
    column({
        vendorKey: 'month',
        type: DimensionType.DATE,
        filterOperators: [],
        grain: { column: 'date', grain: TimeFrames.MONTH },
    }),
];

/** The user properties a report segments by, one at a time. */
const USER_PROPERTY_COLUMNS = [
    'country',
    'region',
    'city',
    'platform',
    'os',
    'device_type',
    'language',
    'version',
].map((vendorKey) =>
    column({
        vendorKey,
        type: DimensionType.STRING,
        filterOperators: AMPLITUDE_PROPERTY_FILTERS,
    }),
);

const valueColumn = (vendorKey: string, regroup = NON_ADDITIVE) =>
    column({
        vendorKey,
        type: DimensionType.NUMBER,
        filterOperators: [],
        regroup,
    });

/** The hour of an event, in the project time zone; event segmentation only. */
const HOUR_COLUMN = column({
    vendorKey: 'hour',
    type: DimensionType.TIMESTAMP,
    filterOperators: [],
    grain: { column: 'date', grain: TimeFrames.HOUR },
});

/** The chart a saved chart table reads: the id in its URL, filter only. */
const CHART_ID_COLUMN = column({
    vendorKey: 'chart_id',
    type: DimensionType.STRING,
    filterOperators: AMPLITUDE_EVENT_FILTERS,
});

const groupColumn = (vendorKey: string, type = DimensionType.STRING) =>
    column({ vendorKey, type, filterOperators: [] });

/**
 * Charts saved in Amplitude (/api/3/chart/:id/query), one table per chart
 * type. Amplitude computes each chart as saved, with its own date range,
 * so nothing is regrouped or filtered here but the chart id.
 */
export const AMPLITUDE_SAVED_CHART_TABLES: LiveCatalogTable[] = [
    {
        name: 'saved_segmentation',
        maxDimensions: null,
        maxMetrics: null,
        dateRange: null,
        incompatible: [],
        columns: [
            CHART_ID_COLUMN,
            groupColumn('date', DimensionType.DATE),
            groupColumn('series_index', DimensionType.NUMBER),
            groupColumn('series_label'),
            valueColumn('value'),
        ],
    },
    {
        name: 'saved_funnel',
        maxDimensions: null,
        maxMetrics: null,
        dateRange: null,
        incompatible: [],
        columns: [
            CHART_ID_COLUMN,
            groupColumn('segment_index', DimensionType.NUMBER),
            groupColumn('group_value'),
            groupColumn('step_number', DimensionType.NUMBER),
            groupColumn('step_event'),
            valueColumn('users'),
            valueColumn('conversion_rate'),
            valueColumn('step_conversion_rate'),
            valueColumn('average_time_to_convert_seconds'),
        ],
    },
    {
        name: 'saved_retention',
        maxDimensions: null,
        maxMetrics: null,
        dateRange: null,
        incompatible: [],
        columns: [
            CHART_ID_COLUMN,
            groupColumn('segment_index', DimensionType.NUMBER),
            groupColumn('date', DimensionType.DATE),
            groupColumn('period', DimensionType.NUMBER),
            valueColumn('retained_users'),
            valueColumn('cohort_users'),
            valueColumn(
                'retention_rate',
                ratio('retained_users', 'cohort_users'),
            ),
        ],
    },
];

/** What Amplitude's Dashboard REST API offers: one table per chart type. */
export const AMPLITUDE_TABLES: LiveCatalogTable[] = [
    // Event segmentation (/api/2/events/segmentation). Totals add up
    // across days and property values; uniques count each user once per
    // row, so they don't.
    {
        name: 'events',
        maxDimensions: null,
        maxMetrics: null,
        dateRange: { column: 'date', defaultDays: 30 },
        incompatible: [],
        columns: [
            ...DATE_COLUMNS,
            HOUR_COLUMN,
            column({
                vendorKey: 'event_type',
                type: DimensionType.STRING,
                filterOperators: AMPLITUDE_EVENT_FILTERS,
            }),
            ...USER_PROPERTY_COLUMNS,
            valueColumn('event_count', ADDITIVE),
            valueColumn('unique_users'),
            valueColumn(
                'events_per_user',
                ratio('event_count', 'unique_users'),
            ),
            valueColumn('percent_of_active_users'),
        ],
    },
    // Active and new users (/api/2/users). A user is new once, so new
    // users add up; active users are counted once per period and don't.
    {
        name: 'users',
        maxDimensions: null,
        maxMetrics: null,
        dateRange: { column: 'date', defaultDays: 30 },
        incompatible: [],
        columns: [
            ...DATE_COLUMNS,
            ...USER_PROPERTY_COLUMNS,
            valueColumn('active_users'),
            valueColumn('new_users', ADDITIVE),
        ],
    },
    // Funnels (/api/2/funnels). Amplitude computes each step's users and
    // conversion; nothing is summed here.
    {
        name: 'funnel',
        maxDimensions: null,
        maxMetrics: null,
        dateRange: { column: 'date', defaultDays: 30 },
        incompatible: [],
        columns: [
            column({
                vendorKey: 'date',
                type: DimensionType.DATE,
                filterOperators: AMPLITUDE_DATE_FILTERS,
            }),
            column({
                vendorKey: 'step_number',
                type: DimensionType.NUMBER,
                filterOperators: [],
            }),
            column({
                vendorKey: 'step_event',
                type: DimensionType.STRING,
                filterOperators: AMPLITUDE_EVENT_FILTERS,
            }),
            column({
                vendorKey: 'conversion_window_days',
                type: DimensionType.NUMBER,
                filterOperators: AMPLITUDE_NUMBER_FILTERS,
            }),
            // The step the event property filters and dimension apply to
            column({
                vendorKey: 'property_step',
                type: DimensionType.NUMBER,
                filterOperators: AMPLITUDE_NUMBER_FILTERS,
            }),
            ...USER_PROPERTY_COLUMNS,
            valueColumn('users'),
            valueColumn('conversion_rate'),
            valueColumn('step_conversion_rate'),
            valueColumn('average_time_to_convert_seconds'),
        ],
    },
    // Retention (/api/2/retention). Amplitude counts each cohort's
    // returning users per period after it started; nothing is summed here.
    {
        name: 'retention',
        maxDimensions: null,
        maxMetrics: null,
        dateRange: { column: 'date', defaultDays: 30 },
        incompatible: [],
        columns: [
            ...DATE_COLUMNS,
            // The periods after start, at the grain the cohort date sets
            column({
                vendorKey: 'period',
                type: DimensionType.NUMBER,
                filterOperators: [],
            }),
            column({
                vendorKey: 'start_event',
                type: DimensionType.STRING,
                filterOperators: AMPLITUDE_EVENT_FILTERS,
            }),
            column({
                vendorKey: 'return_event',
                type: DimensionType.STRING,
                filterOperators: AMPLITUDE_EVENT_FILTERS,
            }),
            valueColumn('retained_users'),
            valueColumn('cohort_users'),
            valueColumn(
                'retention_rate',
                ratio('retained_users', 'cohort_users'),
            ),
        ],
    },
    // Sessions (/api/2/sessions/average and /api/2/sessions/peruser), per day.
    {
        name: 'sessions',
        maxDimensions: null,
        maxMetrics: null,
        dateRange: { column: 'date', defaultDays: 30 },
        incompatible: [],
        columns: [
            DATE_COLUMNS[0],
            valueColumn('average_session_length_seconds'),
            valueColumn('sessions_per_user'),
        ],
    },
    ...AMPLITUDE_SAVED_CHART_TABLES,
];

/** User or event properties a Refresh keeps; projects can define thousands. */
export const AMPLITUDE_MAX_SCANNED_PROPERTIES = 2_000;

/** The vendor type of a discovered user property column. */
export const AMPLITUDE_USER_PROPERTY_TYPE = 'user_property';

/** The vendor type of a discovered event property column. */
export const AMPLITUDE_EVENT_PROPERTY_TYPE = 'event_property';

/** The tables whose reports filter and group by user properties. */
const USER_PROPERTY_TABLES = ['events', 'users', 'funnel'];

/** The tables whose reports filter and group by event properties. */
const EVENT_PROPERTY_TABLES = ['events', 'funnel'];

const propertyDefinitionSchema = z.object({
    name: z.string(),
    description: z.string().nullish(),
});

const metadataSchema = z.object({
    userProperties: z.array(propertyDefinitionSchema).optional(),
    eventProperties: z.array(propertyDefinitionSchema).optional(),
});
type AmplitudeMetadata = z.infer<typeof metadataSchema>;

// Taxonomy API (all plans): custom properties are named `gp:<name>`
const taxonomyUserPropertiesSchema = z.object({
    data: z.array(
        z
            .object({
                user_property: z.string(),
                description: z.string().nullish(),
                deleted: z.boolean().optional(),
                is_hidden: z.boolean().optional(),
            })
            .passthrough(),
    ),
});

// Without an event type, Amplitude lists every event property once
const taxonomyEventPropertiesSchema = z.object({
    data: z.array(
        z
            .object({
                event_property: z.string(),
                description: z.string().nullish(),
                deleted: z.boolean().optional(),
                is_hidden: z.boolean().optional(),
            })
            .passthrough(),
    ),
});

const isReadable = (
    name: string,
    { deleted, is_hidden: hidden }: { deleted?: boolean; is_hidden?: boolean },
) => !deleted && !hidden && AMPLITUDE_PROPERTY_NAME.test(name);

/** Keeps each name's first entry: Amplitude may list a property per event. */
const isFirstOfName = () => {
    const seen = new Set<string>();
    return ({ name }: { name: string }) => {
        if (seen.has(name)) return false;
        seen.add(name);
        return true;
    };
};

const toDefinitions = (
    properties: { name: string; description?: string | null }[],
) =>
    properties
        .slice(0, AMPLITUDE_MAX_SCANNED_PROPERTIES)
        .map(({ name, description }) => ({
            name,
            description: description?.trim() || null,
        }));

/**
 * The project's custom user properties and its event properties, from the
 * Taxonomy API: visible, not deleted, named so reports take them, capped.
 */
export const scanAmplitudeProperties = async ({
    runtime,
}: {
    runtime: LiveRuntime;
}): Promise<AmplitudeMetadata> => {
    const [users, events] = await Promise.all([
        runtime.fetch(
            {
                method: 'GET',
                path: AMPLITUDE_PATHS.userProperties,
                body: undefined,
            },
            taxonomyUserPropertiesSchema,
        ),
        runtime.fetch(
            {
                method: 'GET',
                path: AMPLITUDE_PATHS.eventProperties,
                body: undefined,
            },
            taxonomyEventPropertiesSchema,
        ),
    ]);
    return {
        userProperties: toDefinitions(
            users.data
                .filter(
                    (property) =>
                        property.user_property.startsWith(
                            AMPLITUDE_CUSTOM_USER_PROPERTY_PREFIX,
                        ) && isReadable(property.user_property, property),
                )
                .map(({ user_property: name, description }) => ({
                    name,
                    description,
                })),
        ),
        eventProperties: toDefinitions(
            events.data
                .filter(
                    (property) =>
                        !property.event_property.startsWith(
                            AMPLITUDE_CUSTOM_USER_PROPERTY_PREFIX,
                        ) && isReadable(property.event_property, property),
                )
                .map(({ event_property: name, description }) => ({
                    name,
                    description,
                }))
                .filter(isFirstOfName()),
        ),
    };
};

/** A column per custom user property, as Amplitude names it (`gp:plan`). */
export const toAmplitudeUserPropertyColumns = (
    properties: AmplitudeMetadata['userProperties'] = [],
    taken: string[] = [],
): LiveCatalogColumn[] => {
    const keys = toUniqueLiveColumnKeys(
        properties.map(({ name }) => name),
        taken,
    );
    return properties.map(({ name, description }, index) => {
        const label = name.slice(AMPLITUDE_CUSTOM_USER_PROPERTY_PREFIX.length);
        return column({
            key: keys[index],
            vendorKey: name,
            label,
            description:
                description ||
                `The ${label} user property, as sent to Amplitude.`,
            vendorType: AMPLITUDE_USER_PROPERTY_TYPE,
            type: DimensionType.STRING,
            filterOperators: AMPLITUDE_PROPERTY_FILTERS,
        });
    });
};

/**
 * A column per event property, named `event.<name>` apart from user
 * properties; events without the property count as `(none)`.
 */
export const toAmplitudeEventPropertyColumns = (
    properties: AmplitudeMetadata['eventProperties'] = [],
    taken: string[] = [],
): LiveCatalogColumn[] => {
    const vendorKeys = properties.map(
        ({ name }) => `${AMPLITUDE_EVENT_PROPERTY_PREFIX}${name}`,
    );
    const keys = toUniqueLiveColumnKeys(vendorKeys, taken);
    return properties.map(({ name, description }, index) =>
        column({
            key: keys[index],
            vendorKey: vendorKeys[index],
            label: name,
            description:
                description ||
                `The ${name} event property, as sent to Amplitude with each event.`,
            vendorType: AMPLITUDE_EVENT_PROPERTY_TYPE,
            type: DimensionType.STRING,
            filterOperators: AMPLITUDE_PROPERTY_FILTERS,
        }),
    );
};

/**
 * The reports every project has, then the custom user properties and the
 * event properties (Events and Funnel) a Refresh finds.
 */
export const amplitudeCatalog = defineLiveCatalog<
    ApiConnectorType.AMPLITUDE,
    AmplitudeMetadata
>({
    kind: 'reports',
    tables: AMPLITUDE_TABLES,
    scan: scanAmplitudeProperties,
    metadata: metadataSchema,
    extend: ({ userProperties, eventProperties }) => ({
        columns: Object.fromEntries(
            AMPLITUDE_TABLES.filter(({ name }) =>
                USER_PROPERTY_TABLES.includes(name),
            ).map((table) => {
                const users = toAmplitudeUserPropertyColumns(
                    userProperties,
                    table.columns.map(({ key }) => key),
                );
                const events = EVENT_PROPERTY_TABLES.includes(table.name)
                    ? toAmplitudeEventPropertyColumns(
                          eventProperties,
                          [...table.columns, ...users].map(({ key }) => key),
                      )
                    : [];
                return [table.name, [...users, ...events]];
            }),
        ),
    }),
});
