import {
    DimensionType,
    FilterOperator,
    getErrorMessage,
    type ApiConnectorType,
    type ApiSourceSchemaScan,
    type QuerySourceSchemaTable,
} from '@lightdash/common';
import { z } from 'zod';
import {
    ADDITIVE,
    column,
    defineLiveCatalog,
    NON_ADDITIVE,
    toUniqueLiveColumnKeys,
    type LiveCatalogColumn,
    type LiveCatalogTable,
    type LiveQueryResult,
    type LiveRuntime,
} from '../../sdk';
import {
    getPostHogPropertyDefinitionsPrefix,
    type PostHogSettings,
} from './api';

export const POSTHOG_NULL_FILTERS = [
    FilterOperator.NULL,
    FilterOperator.NOT_NULL,
];

export const POSTHOG_STRING_FILTERS = [
    FilterOperator.EQUALS,
    FilterOperator.NOT_EQUALS,
    FilterOperator.INCLUDE,
    FilterOperator.NOT_INCLUDE,
    FilterOperator.STARTS_WITH,
    FilterOperator.ENDS_WITH,
    ...POSTHOG_NULL_FILTERS,
];

export const POSTHOG_NUMBER_FILTERS = [
    FilterOperator.EQUALS,
    FilterOperator.NOT_EQUALS,
    FilterOperator.LESS_THAN,
    FilterOperator.LESS_THAN_OR_EQUAL,
    FilterOperator.GREATER_THAN,
    FilterOperator.GREATER_THAN_OR_EQUAL,
    FilterOperator.IN_BETWEEN,
    ...POSTHOG_NULL_FILTERS,
];

export const POSTHOG_DATE_FILTERS = [
    FilterOperator.EQUALS,
    FilterOperator.NOT_EQUALS,
    FilterOperator.IN_THE_PAST,
    FilterOperator.NOT_IN_THE_PAST,
    FilterOperator.IN_THE_CURRENT,
    FilterOperator.IN_BETWEEN,
    FilterOperator.LESS_THAN,
    FilterOperator.GREATER_THAN,
    ...POSTHOG_NULL_FILTERS,
];

export const POSTHOG_BOOLEAN_FILTERS = [
    FilterOperator.EQUALS,
    ...POSTHOG_NULL_FILTERS,
];

export const POSTHOG_FILTERS_BY_TYPE: Record<DimensionType, FilterOperator[]> =
    {
        [DimensionType.STRING]: POSTHOG_STRING_FILTERS,
        [DimensionType.NUMBER]: POSTHOG_NUMBER_FILTERS,
        [DimensionType.DATE]: POSTHOG_DATE_FILTERS,
        [DimensionType.TIMESTAMP]: POSTHOG_DATE_FILTERS,
        [DimensionType.BOOLEAN]: POSTHOG_BOOLEAN_FILTERS,
    };

export const POSTHOG_METRIC_FILTERS = POSTHOG_NUMBER_FILTERS.filter(
    (operator) => !POSTHOG_NULL_FILTERS.includes(operator),
);

/** PostHog's events table, read with HogQL. */
export const POSTHOG_TABLES: LiveCatalogTable[] = [
    {
        name: 'events',
        maxDimensions: null,
        maxMetrics: null,
        dateRange: { column: 'timestamp_2', defaultDays: 30 },
        incompatible: [],
        columns: [
            column({
                vendorKey: 'timestamp',
                type: DimensionType.TIMESTAMP,
                filterOperators: POSTHOG_DATE_FILTERS,
                sql: '${TABLE}.timestamp',
            }),
            // The day, week and month of the timestamp, in the project time zone
            column({
                key: 'timestamp_2',
                vendorKey: 'timestamp',
                type: DimensionType.DATE,
                filterOperators: POSTHOG_DATE_FILTERS,
                sql: 'toDate(${TABLE}.timestamp)',
            }),
            column({
                key: 'timestamp_3',
                vendorKey: 'timestamp',
                type: DimensionType.DATE,
                filterOperators: POSTHOG_DATE_FILTERS,
                sql: 'toStartOfWeek(${TABLE}.timestamp, 1)',
            }),
            column({
                key: 'timestamp_4',
                vendorKey: 'timestamp',
                type: DimensionType.DATE,
                filterOperators: POSTHOG_DATE_FILTERS,
                sql: 'toStartOfMonth(${TABLE}.timestamp)',
            }),
            column({
                vendorKey: 'event',
                type: DimensionType.STRING,
                filterOperators: POSTHOG_STRING_FILTERS,
                sql: '${TABLE}.event',
            }),
            column({
                vendorKey: 'distinct_id',
                type: DimensionType.STRING,
                filterOperators: POSTHOG_STRING_FILTERS,
                sql: '${TABLE}.distinct_id',
            }),
            column({
                vendorKey: 'person_id',
                type: DimensionType.STRING,
                filterOperators: POSTHOG_STRING_FILTERS,
                sql: 'toString(${TABLE}.person_id)',
            }),
            ...[
                'properties.$current_url',
                'properties.$pathname',
                'properties.$referring_domain',
                'properties.utm_source',
                'properties.$browser',
                'properties.$os',
                'properties.$device_type',
                'properties.$geoip_country_code',
            ].map((vendorKey) =>
                column({
                    vendorKey,
                    type: DimensionType.STRING,
                    filterOperators: POSTHOG_STRING_FILTERS,
                    sql: `\${TABLE}.${vendorKey}`,
                }),
            ),
            column({
                vendorKey: 'event_count',
                type: DimensionType.NUMBER,
                filterOperators: POSTHOG_METRIC_FILTERS,
                sql: '${TABLE}.uuid',
                // A count of event rows (https://posthog.com/docs/sql)
                regroup: ADDITIVE,
            }),
            column({
                vendorKey: 'unique_users',
                type: DimensionType.NUMBER,
                filterOperators: POSTHOG_METRIC_FILTERS,
                sql: '${TABLE}.person_id',
                regroup: NON_ADDITIVE,
            }),
            column({
                vendorKey: 'unique_sessions',
                type: DimensionType.NUMBER,
                filterOperators: POSTHOG_METRIC_FILTERS,
                // Events without a session have an empty session ID
                sql: "nullIf(${TABLE}.$session_id, '')",
                // Sessions can span days, so daily counts overlap
                regroup: NON_ADDITIVE,
            }),
        ],
    },
];

/** Properties a scan keeps per kind; PostHog projects can define thousands. */
export const POSTHOG_MAX_SCANNED_PROPERTIES = 2000;

const propertyDefinitionsSchema = z.object({
    results: z.array(
        z.object({
            name: z.string(),
            property_type: z.string().nullish(),
            description: z.string().nullish(),
        }),
    ),
});

const metadataSchema = z.object({
    properties: z
        .object({
            event: propertyDefinitionsSchema.optional().catch(undefined),
            person: propertyDefinitionsSchema.optional().catch(undefined),
        })
        .optional(),
});

// Only names that need no quoting, so a property name can never change the query.
const PROPERTY_NAME = /^[$A-Za-z_][$A-Za-z0-9_]{0,99}$/;

const TYPES_BY_PROPERTY_TYPE: Record<string, DimensionType> = {
    Numeric: DimensionType.NUMBER,
    Boolean: DimensionType.BOOLEAN,
    DateTime: DimensionType.TIMESTAMP,
};

export type PostHogPropertyKind = 'event' | 'person';

const PROPERTY_PATHS: Record<PostHogPropertyKind, string> = {
    event: 'properties',
    person: 'person.properties',
};

/**
 * A property's name in snake case: `$geoip_city_name` → `geoip_city_name`.
 * Properties of one kind whose names read alike in it are one to the table.
 */
export const toPostHogPropertySlug = (property: string) =>
    property
        .replace(/[^A-Za-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '')
        .toLowerCase();

/**
 * A column per event and person property PostHog knows, read from its
 * property definitions, with the kind in `facts.kind`. Properties the
 * declared columns already read are skipped, as is all but the first of a
 * kind whose names read alike; PostHog's own (`$lib_version`) are system
 * columns, and unreadable definitions add nothing. Column keys come after
 * the declared ones.
 */
export const toPostHogPropertyColumns = (
    propertyDefinitions: Record<PostHogPropertyKind, unknown>,
): LiveCatalogColumn[] => {
    const [events] = POSTHOG_TABLES;
    const covered = new Set(events.columns.map(({ vendorKey }) => vendorKey));
    const seen = new Set<string>();
    const toProperties = (kind: PostHogPropertyKind) => {
        const parsed = propertyDefinitionsSchema.safeParse(
            propertyDefinitions[kind],
        );
        if (!parsed.success) {
            return [];
        }
        return parsed.data.results
            .filter(({ name }) => PROPERTY_NAME.test(name))
            .slice(0, POSTHOG_MAX_SCANNED_PROPERTIES)
            .map(({ name, property_type: propertyType, description }) => ({
                kind,
                name,
                vendorKey: `${PROPERTY_PATHS[kind]}.${name}`,
                description: description?.trim() || undefined,
                type:
                    TYPES_BY_PROPERTY_TYPE[propertyType ?? ''] ??
                    DimensionType.STRING,
            }));
    };
    const scanned = [
        ...toProperties('event'),
        ...toProperties('person'),
    ].filter(({ kind, name, vendorKey }) => {
        const slug = `${kind}:${toPostHogPropertySlug(name)}`;
        if (seen.has(slug) || covered.has(vendorKey)) {
            return false;
        }
        seen.add(slug);
        return true;
    });
    const keys = toUniqueLiveColumnKeys(
        scanned.map(({ vendorKey }) => vendorKey),
        events.columns.map(({ key }) => key),
    );
    return scanned.map(({ kind, name, vendorKey, description, type }, index) =>
        column({
            key: keys[index],
            vendorKey,
            label: name,
            description,
            system: name.startsWith('$') || undefined,
            facts: { kind },
            type,
            filterOperators: POSTHOG_FILTERS_BY_TYPE[type],
            sql:
                type === DimensionType.NUMBER
                    ? `toFloat(\${TABLE}.${vendorKey})`
                    : `\${TABLE}.${vendorKey}`,
        }),
    );
};

export const POSTHOG_SCAN_WINDOW_DAYS = 30;
const MAX_EVENTS = 1_000;
const MAX_PROPERTY_KEYS = 500;
const PROPERTY_SAMPLE_ROWS = 10_000;
const DESCRIBED_EVENTS = 50;
const PLAIN_PROPERTY_KEY = /^[A-Za-z_$][A-Za-z0-9_$]*$/;

const toPropertyReference = (key: string): string =>
    PLAIN_PROPERTY_KEY.test(key)
        ? `properties.${key}`
        : `properties['${key.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}']`;

export const POSTHOG_EVENTS_QUERY = `SELECT event AS event_name, count() AS event_count
FROM events
WHERE timestamp > now() - INTERVAL ${POSTHOG_SCAN_WINDOW_DAYS} DAY
GROUP BY event_name
ORDER BY event_count DESC`;

// Samples recent events so the key scan stays cheap on large projects.
export const POSTHOG_PROPERTY_KEYS_QUERY = `SELECT property_key, count() AS occurrences
FROM (
    SELECT arrayJoin(JSONExtractKeys(properties)) AS property_key
    FROM events
    WHERE timestamp > now() - INTERVAL 1 DAY
    LIMIT ${PROPERTY_SAMPLE_ROWS}
)
GROUP BY property_key
ORDER BY occurrences DESC`;

/** Each call runs as its own query: a metered source allows one call per query. */
export type RunLiveQuery = (args: {
    query: string;
    limit: number;
}) => Promise<LiveQueryResult>;

/** Two HogQL calls: event names with counts, then property keys from a sample. */
export const scanPostHogSchema = async (
    runQuery: RunLiveQuery,
    now: () => Date = () => new Date(),
): Promise<ApiSourceSchemaScan> => {
    const events = await runQuery({
        query: POSTHOG_EVENTS_QUERY,
        limit: MAX_EVENTS,
    });
    let propertyKeys: string[] | null;
    try {
        const properties = await runQuery({
            query: POSTHOG_PROPERTY_KEYS_QUERY,
            limit: MAX_PROPERTY_KEYS,
        });
        propertyKeys = properties.rows.flatMap(({ property_key: key }) =>
            typeof key === 'string' ? [key] : [],
        );
    } catch {
        propertyKeys = null;
    }
    return {
        status: 'ready',
        scannedAt: now(),
        windowDays: POSTHOG_SCAN_WINDOW_DAYS,
        events: events.rows.flatMap(
            ({ event_name: name, event_count: count }) =>
                typeof name === 'string'
                    ? [{ name, count: Number(count) || 0 }]
                    : [],
        ),
        eventsTruncated: events.hasMoreRows,
        propertyKeys,
    };
};

export const toFailedScan = (
    error: unknown,
    now: () => Date = () => new Date(),
): ApiSourceSchemaScan => ({
    status: 'failed',
    scannedAt: now(),
    error: getErrorMessage(error),
});

/** A scanned connection as a schema table: the events table, with its busiest events in the description. */
export const toPostHogSchemaTable = (
    connection: { connectionUuid: string; name: string },
    scan: Extract<ApiSourceSchemaScan, { status: 'ready' }>,
): QuerySourceSchemaTable => ({
    reference: connection.connectionUuid,
    label: connection.name,
    description: `HogQL table "events" in PostHog. ${
        scan.events.length
    } event names seen in the last ${scan.windowDays} days, busiest first: ${scan.events
        .slice(0, DESCRIBED_EVENTS)
        .map(({ name, count }) => `${JSON.stringify(name)} (${count})`)
        .join(', ')}${scan.events.length > DESCRIBED_EVENTS ? ', …' : ''}`,
    columns: [
        { name: 'event', type: DimensionType.STRING },
        { name: 'timestamp', type: DimensionType.TIMESTAMP },
        { name: 'distinct_id', type: DimensionType.STRING },
        { name: 'person_id', type: DimensionType.STRING },
        ...(scan.propertyKeys ?? []).map((key) => ({
            name: toPropertyReference(key),
            type: DimensionType.STRING,
        })),
    ].map(({ name, type }) => ({
        reference: name,
        type,
        label: null,
        description: null,
    })),
});

const PROPERTY_DEFINITIONS_PAGE_SIZE = 500;

const propertyDefinitionsPageSchema = z.object({
    next: z.string().nullish(),
    results: z.array(z.unknown()),
});

/** Every property definition of one kind, a page at a time, up to the scan cap. */
const readPropertyDefinitions = async (
    projectId: string,
    type: PostHogPropertyKind,
    runtime: LiveRuntime,
): Promise<{ results: unknown[] }> => {
    const readPage = async (offset: number) => {
        const response = await runtime.send({
            method: 'GET',
            path: getPostHogPropertyDefinitionsPrefix(projectId),
            query: {
                type,
                limit: String(PROPERTY_DEFINITIONS_PAGE_SIZE),
                ...(offset > 0 ? { offset: String(offset) } : {}),
            },
            body: null,
        });
        const page = propertyDefinitionsPageSchema.safeParse(response.body);
        return page.success ? page.data : { results: [], next: null };
    };
    const readFrom = async (offset: number): Promise<unknown[]> => {
        const page = await readPage(offset);
        const nextOffset = offset + page.results.length;
        const hasMore =
            Boolean(page.next) &&
            page.results.length > 0 &&
            nextOffset < POSTHOG_MAX_SCANNED_PROPERTIES;
        return hasMore
            ? [...page.results, ...(await readFrom(nextOffset))]
            : page.results;
    };
    return { results: await readFrom(0) };
};

/** Reads the event and person property definitions the explore adds fields for. */
export const scanPostHogProperties = async ({
    settings: { projectId },
    runtime,
}: {
    settings: PostHogSettings;
    runtime: LiveRuntime;
}): Promise<unknown> => {
    const [event, person] = await Promise.all([
        readPropertyDefinitions(projectId, 'event', runtime),
        readPropertyDefinitions(projectId, 'person', runtime),
    ]);
    return { properties: { event, person } };
};

/** The events table, then a column per event and person property a Refresh finds. */
export const postHogCatalog = defineLiveCatalog<
    ApiConnectorType.POSTHOG,
    z.infer<typeof metadataSchema>
>({
    kind: 'sql',
    tables: POSTHOG_TABLES,
    scan: scanPostHogProperties,
    metadata: metadataSchema,
    extend: ({ properties }) => {
        if (!properties) {
            return {};
        }
        const [events] = POSTHOG_TABLES;
        return {
            columns: {
                [events.name]: toPostHogPropertyColumns({
                    event: properties.event,
                    person: properties.person,
                }),
            },
        };
    },
});
