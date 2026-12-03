import {
    ApiConnectorType,
    DimensionType,
    FilterOperator,
    getHubspotPropertiesPath,
    HUBSPOT_OBJECTS,
    HUBSPOT_OWNERS_PATH,
    HUBSPOT_SCHEMAS_PATH,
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
    HUBSPOT_CUSTOM_OBJECT_ID,
    HUBSPOT_LABEL_SUFFIX,
    isUnreadableObjectError,
} from './api';

export const HUBSPOT_TEXT_FILTERS = [
    FilterOperator.EQUALS,
    FilterOperator.NOT_EQUALS,
    FilterOperator.INCLUDE,
    FilterOperator.NOT_INCLUDE,
];

/** Options match HubSpot's internal values exactly. */
export const HUBSPOT_CHOICE_FILTERS = [
    FilterOperator.EQUALS,
    FilterOperator.NOT_EQUALS,
];

export const HUBSPOT_NUMBER_FILTERS = [
    FilterOperator.EQUALS,
    FilterOperator.NOT_EQUALS,
    FilterOperator.GREATER_THAN,
    FilterOperator.GREATER_THAN_OR_EQUAL,
    FilterOperator.LESS_THAN,
    FilterOperator.LESS_THAN_OR_EQUAL,
    FilterOperator.IN_BETWEEN,
];

export const HUBSPOT_DATE_FILTERS = [
    FilterOperator.EQUALS,
    FilterOperator.IN_THE_PAST,
    FilterOperator.IN_THE_NEXT,
    FilterOperator.IN_THE_CURRENT,
    FilterOperator.IN_BETWEEN,
    FilterOperator.GREATER_THAN,
    FilterOperator.GREATER_THAN_OR_EQUAL,
    FilterOperator.LESS_THAN,
    FilterOperator.LESS_THAN_OR_EQUAL,
];

export const HUBSPOT_BOOLEAN_FILTERS = [FilterOperator.EQUALS];

/** A property has a value or not: HubSpot search's HAS_PROPERTY and NOT_HAS_PROPERTY. */
const HUBSPOT_PRESENCE_FILTERS = [FilterOperator.NOT_NULL, FilterOperator.NULL];

const withPresence = (operators: FilterOperator[]) => [
    ...operators,
    ...HUBSPOT_PRESENCE_FILTERS,
];

/** The columns every object's table has: the record's ID and dates, and HubSpot search's total. */
const RECORD_COLUMNS = [
    column({
        vendorKey: 'id',
        type: DimensionType.STRING,
        filterOperators: HUBSPOT_CHOICE_FILTERS,
    }),
    column({
        vendorKey: 'createdAt',
        type: DimensionType.TIMESTAMP,
        filterOperators: HUBSPOT_DATE_FILTERS,
    }),
    column({
        vendorKey: 'updatedAt',
        type: DimensionType.TIMESTAMP,
        filterOperators: HUBSPOT_DATE_FILTERS,
    }),
    column({
        vendorKey: 'total',
        type: DimensionType.NUMBER,
        filterOperators: [],
        // HubSpot search's total counts the matching records
        regroup: ADDITIVE,
    }),
];

/**
 * One object's table, read through HubSpot search. Its rules only see the
 * declared columns; compile refuses the total with a scanned property too.
 */
const toHubspotObjectTable = (
    name: string,
    apiName?: string,
): LiveCatalogTable => ({
    name,
    ...(apiName !== undefined ? { apiName } : {}),
    maxDimensions: null,
    maxMetrics: null,
    dateRange: null,
    incompatible: [
        {
            columns: ['total'],
            with: ['id', 'created_at', 'updated_at'],
            reason: "HubSpot search returns one total, so Count can't be split by a field. Filter by the field instead, or list records without Count.",
            selectedOnly: true,
        },
    ],
    columns: RECORD_COLUMNS,
});

/** What HubSpot offers: each CRM object's records, then its pipelines and stages. */
export const HUBSPOT_TABLES: LiveCatalogTable[] = [
    ...HUBSPOT_OBJECTS.map((object) => toHubspotObjectTable(object)),
    {
        name: 'pipeline_stages',
        maxDimensions: null,
        maxMetrics: null,
        dateRange: null,
        incompatible: [],
        columns: [
            column({
                vendorKey: 'objectType',
                type: DimensionType.STRING,
                filterOperators: HUBSPOT_CHOICE_FILTERS,
            }),
            column({
                vendorKey: 'pipelineId',
                type: DimensionType.STRING,
                filterOperators: [],
            }),
            column({
                vendorKey: 'pipelineLabel',
                type: DimensionType.STRING,
                filterOperators: [],
            }),
            column({
                vendorKey: 'pipelineDisplayOrder',
                type: DimensionType.NUMBER,
                filterOperators: [],
            }),
            column({
                vendorKey: 'stageId',
                type: DimensionType.STRING,
                filterOperators: [],
            }),
            column({
                vendorKey: 'stageLabel',
                type: DimensionType.STRING,
                filterOperators: [],
            }),
            column({
                vendorKey: 'stageDisplayOrder',
                type: DimensionType.NUMBER,
                filterOperators: [],
            }),
            column({
                vendorKey: 'probability',
                type: DimensionType.NUMBER,
                filterOperators: [],
            }),
            column({
                vendorKey: 'isClosed',
                type: DimensionType.BOOLEAN,
                filterOperators: [],
            }),
        ],
    },
];

/** The keys of the columns every object's table has. */
export const HUBSPOT_RECORD_COLUMN_KEYS = RECORD_COLUMNS.map(({ key }) => key);

/** Properties the record's own columns already read. */
const DECLARED_PROPERTIES = new Set([
    'hs_object_id',
    'createdate',
    'hs_createdate',
    'hs_lastmodifieddate',
    'lastmodifieddate',
]);

/** One object's property list from a scan; anything else reads as none. */
const readHubspotProperties = (scanned: unknown, object: string): unknown =>
    scanned !== null &&
    typeof scanned === 'object' &&
    Object.hasOwn(scanned, object)
        ? (scanned as Record<string, unknown>)[object]
        : undefined;

/** HubSpot property types Lightdash reads, with how it filters them. */
const PROPERTY_RULES: Record<
    string,
    { type: DimensionType; filterOperators: FilterOperator[] }
> = {
    string: {
        type: DimensionType.STRING,
        filterOperators: withPresence(HUBSPOT_TEXT_FILTERS),
    },
    phone_number: {
        type: DimensionType.STRING,
        filterOperators: withPresence(HUBSPOT_TEXT_FILTERS),
    },
    enumeration: {
        type: DimensionType.STRING,
        filterOperators: withPresence(HUBSPOT_CHOICE_FILTERS),
    },
    number: {
        type: DimensionType.NUMBER,
        filterOperators: withPresence(HUBSPOT_NUMBER_FILTERS),
    },
    bool: {
        type: DimensionType.BOOLEAN,
        filterOperators: withPresence(HUBSPOT_BOOLEAN_FILTERS),
    },
    date: {
        type: DimensionType.DATE,
        filterOperators: withPresence(HUBSPOT_DATE_FILTERS),
    },
    datetime: {
        type: DimensionType.TIMESTAMP,
        filterOperators: withPresence(HUBSPOT_DATE_FILTERS),
    },
};

const MAX_SCANNED_PROPERTIES = 400;

// Internal names are lowercase letters, digits and underscores
const PROPERTY_NAME = /^[a-z][a-z0-9_]*$/;

/** HubSpot's own hs_ properties people read often; its other hs_ ones are system columns. */
const USEFUL_HS_PROPERTIES = new Set([
    'hs_is_closed',
    'hs_is_closed_won',
    'hs_deal_stage_probability',
    'hs_forecast_amount',
    'hs_lead_status',
    'hs_analytics_source',
    'hs_pipeline',
    'hs_pipeline_stage',
    'hs_ticket_priority',
    'hs_ticket_category',
    'hs_lead_name',
    'hs_lead_type',
    'hs_lead_label',
]);

/** The property a column reads: itself, or the one a label column shows. */
export const toHubspotPropertyName = (apiName: string) =>
    apiName.endsWith(HUBSPOT_LABEL_SUFFIX)
        ? apiName.slice(0, -HUBSPOT_LABEL_SUFFIX.length)
        : apiName;

export const isHubspotSystemField = (apiName: string) => {
    const property = toHubspotPropertyName(apiName);
    return property.startsWith('hs_') && !USEFUL_HS_PROPERTIES.has(property);
};

/**
 * The names an object's own columns go by in every source: the record's ID
 * and dates, and the count. A property named like one goes by its name with
 * a prefix, from its name alone, so it never changes.
 */
const RECORD_NAMES = new Set([
    'record_id',
    'created_at',
    'updated_at',
    'count',
]);

/** The name a property goes by among its object's columns, which never changes. */
export const toHubspotPropertyAlias = (property: string) =>
    RECORD_NAMES.has(property) ? `property_${property}` : property;

const propertiesSchema = z.object({
    results: z.array(
        z.object({
            name: z.string(),
            label: z.string(),
            type: z.string(),
            fieldType: z.string().optional(),
            description: z.string().nullable().optional(),
            hidden: z.boolean().optional(),
            options: z
                .array(z.object({ label: z.string(), value: z.string() }))
                .optional(),
            /** OWNER for owner properties, custom HubSpot user ones included. */
            referencedObjectType: z.string().nullable().optional(),
        }),
    ),
});

type HubspotProperty = z.infer<typeof propertiesSchema>['results'][number];

const ownerSchema = z.object({
    id: z.string(),
    email: z.string().nullable().optional(),
    firstName: z.string().nullable().optional(),
    lastName: z.string().nullable().optional(),
    teams: z.array(z.object({ id: z.string(), name: z.string() })).optional(),
});

/** Owner and team names by ID, from the owners a scan read. */
export type HubspotOwnerLabels = {
    owners: Record<string, string>;
    teams: Record<string, string>;
};

/**
 * Names by owner ID and team ID. An owner shows their full name, or their
 * email without one; owners who share a name also show their email, so
 * filtering by a name finds one owner. Active owners come first and win.
 */
export const toHubspotOwnerLabels = (owners: unknown): HubspotOwnerLabels => {
    const parsed = (Array.isArray(owners) ? owners : []).flatMap((owner) => {
        const result = ownerSchema.safeParse(owner);
        return result.success ? [result.data] : [];
    });
    const byId = new Map<string, (typeof parsed)[number]>();
    parsed.forEach((owner) => {
        if (!byId.has(owner.id)) {
            byId.set(owner.id, owner);
        }
    });
    const unique = [...byId.values()];
    const toName = ({
        id,
        email,
        firstName,
        lastName,
    }: (typeof unique)[number]) =>
        [firstName, lastName]
            .filter((part) => part?.trim())
            .join(' ')
            .trim() ||
        email?.trim() ||
        id;
    const nameCounts = new Map<string, number>();
    unique.forEach((owner) => {
        const name = toName(owner);
        nameCounts.set(name, (nameCounts.get(name) ?? 0) + 1);
    });
    return {
        owners: Object.fromEntries(
            unique.map((owner) => {
                const name = toName(owner);
                const shared =
                    (nameCounts.get(name) ?? 0) > 1 &&
                    owner.email?.trim() &&
                    name !== owner.email.trim();
                return [owner.id, shared ? `${name} (${owner.email})` : name];
            }),
        ),
        teams: Object.fromEntries(
            unique.flatMap(({ teams }) =>
                (teams ?? []).map(({ id, name }) => [id, name]),
            ),
        ),
    };
};

const OWNER_OBJECT_TYPE = 'OWNER';
/** Properties that hold team IDs; HubSpot marks none of them like owners. */
const TEAM_PROPERTIES = new Set([
    'hubspot_team_id',
    'hs_all_team_ids',
    'hs_all_accessible_team_ids',
    'hs_assigned_team_ids',
    'hs_shared_team_ids',
]);

const isOwnerProperty = ({ referencedObjectType }: HubspotProperty) =>
    referencedObjectType === OWNER_OBJECT_TYPE;

/** Names by ID for an owner or team property; none without any. */
const toIdLabels = (
    property: HubspotProperty,
    { owners, teams }: HubspotOwnerLabels,
): Record<string, string> | null => {
    if (isOwnerProperty(property)) {
        return Object.keys(owners).length > 0 ? owners : null;
    }
    if (TEAM_PROPERTIES.has(property.name)) {
        return Object.keys(teams).length > 0 ? teams : null;
    }
    return null;
};

const NO_OWNER_LABELS: HubspotOwnerLabels = { owners: {}, teams: {} };

type ColumnFacts = NonNullable<LiveCatalogColumn['facts']>;

/** The facts that are stated; none reads as no facts at all. */
const toFacts = (
    facts: Record<string, ColumnFacts[string] | undefined>,
): ColumnFacts | undefined => {
    const stated = Object.entries(facts).flatMap(
        ([name, value]): [string, ColumnFacts[string]][] =>
            value === undefined ? [] : [[name, value]],
    );
    return stated.length > 0 ? Object.fromEntries(stated) : undefined;
};

/**
 * A column per property of the object, people's own before HubSpot's hs_
 * ones, each with what HubSpot states about it: its label, description and
 * type, and whether it is one of the hs_ properties (`system`). Its facts:
 * `fieldType` is how HubSpot edits it, such as `checkbox`; `ids` is `owner`
 * or `team` when its values are IDs whose names the scan read. A dropdown
 * has its options, in HubSpot's order.
 *
 * A dropdown whose labels differ from its values, and an owner or team
 * property with names, adds a column of the labels HubSpot shows, whose
 * `labelOf` fact is the key of the column it labels. It is left out when
 * another property goes by its name. Unknown types and unreadable lists
 * add nothing. Column keys come from the property's name, after the `taken`
 * ones.
 */
export const toHubspotPropertyColumns = (
    properties: unknown,
    ownerLabels: HubspotOwnerLabels = NO_OWNER_LABELS,
    taken: Iterable<string> = [],
): LiveCatalogColumn[] => {
    const parsed = propertiesSchema.safeParse(properties);
    if (!parsed.success) {
        return [];
    }
    const kept = parsed.data.results.filter(
        ({ name, type, hidden }) =>
            !hidden &&
            PROPERTY_NAME.test(name) &&
            !DECLARED_PROPERTIES.has(name) &&
            Object.hasOwn(PROPERTY_RULES, type),
    );
    const scanned = [
        ...kept.filter(({ name }) => !isHubspotSystemField(name)),
        ...kept.filter(({ name }) => isHubspotSystemField(name)),
    ].slice(0, MAX_SCANNED_PROPERTIES);
    const names = new Set([
        ...RECORD_NAMES,
        ...scanned.map(({ name }) => toHubspotPropertyAlias(name)),
    ]);
    const keys = new Set(taken);
    const toColumn = (
        vendorKey: string,
        rest: Omit<LiveCatalogColumn, 'key' | 'vendorKey'>,
    ) => {
        const [key] = toUniqueLiveColumnKeys([vendorKey], keys);
        keys.add(key);
        return column({ key, vendorKey, ...rest });
    };
    return scanned.flatMap((property) => {
        const idLabels = toIdLabels(property, ownerLabels);
        const options =
            property.type === 'enumeration' ? (property.options ?? []) : [];
        const system = isHubspotSystemField(property.name) || undefined;
        const idsOf = TEAM_PROPERTIES.has(property.name) ? 'team' : 'owner';
        const raw = toColumn(property.name, {
            label: property.label,
            description: property.description ?? undefined,
            vendorType: property.type,
            system,
            options: options.length > 0 ? options : undefined,
            facts: toFacts({
                fieldType: property.fieldType,
                ids: idLabels ? idsOf : undefined,
            }),
            ...PROPERTY_RULES[property.type],
        });
        const labelName = `${toHubspotPropertyAlias(property.name)}_label`;
        // A dropdown shows labels only when they differ from its values
        const shown = options.some(({ value, label }) => value !== label)
            ? options
            : [];
        // Owner and team names by ID come before a dropdown's own labels
        const labelled = idLabels
            ? Object.entries(idLabels).map(([value, label]) => ({
                  value,
                  label,
              }))
            : shown;
        if (labelled.length === 0 || names.has(labelName)) {
            return [raw];
        }
        names.add(labelName);
        return [
            raw,
            toColumn(`${property.name}${HUBSPOT_LABEL_SUFFIX}`, {
                label: property.label,
                system,
                options: labelled,
                facts: { labelOf: raw.key },
                type: DimensionType.STRING,
                filterOperators: withPresence(HUBSPOT_CHOICE_FILTERS),
            }),
        ];
    });
};

const OWNERS_PAGE_SIZE = 500;
/** Owner pages read per scan for each of active and archived owners. */
const MAX_OWNER_PAGES = 10;

const ownersPageSchema = z.object({
    results: z.array(z.unknown()),
    paging: z
        .object({ next: z.object({ after: z.string() }).optional() })
        .optional(),
});

/** Every owner, active or archived (deactivated users), as HubSpot returns them. */
const readOwners = async (
    runtime: LiveRuntime,
    archived: boolean,
): Promise<unknown[]> => {
    const owners: unknown[] = [];
    let after: string | undefined;
    for (let page = 0; page < MAX_OWNER_PAGES; page += 1) {
        // Pages follow each other: each needs the cursor before it
        // eslint-disable-next-line no-await-in-loop
        const { results, paging } = await runtime.fetch(
            {
                method: 'GET',
                path: HUBSPOT_OWNERS_PATH,
                query: {
                    limit: String(OWNERS_PAGE_SIZE),
                    archived: String(archived),
                    ...(after ? { after } : {}),
                },
                body: undefined,
            },
            ownersPageSchema,
        );
        owners.push(...results);
        after = paging?.next?.after;
        if (!after) {
            break;
        }
    }
    return owners;
};

/**
 * Active owners, then archived ones, whose names label owner columns. A token
 * without the owners scope reads none, so owner columns keep their IDs.
 */
const scanHubspotOwners = async (
    runtime: LiveRuntime,
): Promise<unknown[] | undefined> => {
    try {
        return [
            ...(await readOwners(runtime, false)),
            ...(await readOwners(runtime, true)),
        ];
    } catch (error) {
        if (isUnreadableObjectError(error)) {
            return undefined;
        }
        throw error;
    }
};

const schemasSchema = z.object({
    results: z.array(
        z.object({
            objectTypeId: z.string(),
            name: z.string(),
            labels: z
                .object({ plural: z.string().nullable().optional() })
                .optional(),
            archived: z.boolean().optional(),
            properties: z.array(z.unknown()).optional(),
        }),
    ),
});

/** A custom object as a Refresh stores it: its id, names and properties. */
const customObjectSchema = z.object({
    objectTypeId: z.string().regex(HUBSPOT_CUSTOM_OBJECT_ID),
    name: z.string(),
    label: z.string(),
    properties: propertiesSchema.optional().catch(undefined),
});

type HubspotCustomObject = z.infer<typeof customObjectSchema>;

/**
 * The account's custom objects, each with its properties: one call. A token
 * without the custom object scopes, or an account without Enterprise, keeps
 * the objects the last Refresh read, none before, so a scope that lapses
 * leaves the tables in place and querying them says which scope is missing.
 */
const scanHubspotCustomObjects = async (
    runtime: LiveRuntime,
    previous: readonly (HubspotCustomObject | undefined)[] = [],
): Promise<unknown[]> => {
    try {
        const { results } = await runtime.fetch(
            { method: 'GET', path: HUBSPOT_SCHEMAS_PATH, body: undefined },
            schemasSchema,
        );
        return results
            .filter(({ archived }) => !archived)
            .map(({ objectTypeId, name, labels, properties }) => ({
                objectTypeId,
                name,
                label: labels?.plural?.trim() || name,
                properties: { results: properties ?? [] },
            }));
    } catch (error) {
        if (isUnreadableObjectError(error)) {
            return previous.flatMap((object) => (object ? [object] : []));
        }
        throw error;
    }
};

/**
 * Reads each object's properties, which become its table's columns: one
 * call per object. An object the token can't read is left out, so the others
 * still build and querying it says which scope is missing. Then reads the
 * owners, whose names label owner columns, and the custom objects. Any other
 * failure, such as a timeout or rate limit, fails the scan and keeps the last
 * one.
 */
const scanHubspotProperties = async ({
    runtime,
    previous,
}: {
    runtime: LiveRuntime;
    previous: {
        customObjects?: readonly (HubspotCustomObject | undefined)[];
    } | null;
}): Promise<unknown> => {
    const lists = await Promise.allSettled(
        HUBSPOT_OBJECTS.map((object) =>
            runtime.fetch(
                {
                    method: 'GET',
                    path: getHubspotPropertiesPath(object),
                    body: undefined,
                },
                z.unknown(),
            ),
        ),
    );
    const rejected = lists.flatMap((list) =>
        list.status === 'rejected' ? [list.reason as unknown] : [],
    );
    const failure = rejected.find((error) => !isUnreadableObjectError(error));
    if (failure !== undefined || rejected.length === lists.length) {
        throw failure ?? rejected[0];
    }
    const owners = await scanHubspotOwners(runtime);
    const customObjects = await scanHubspotCustomObjects(
        runtime,
        previous?.customObjects,
    );
    return {
        ...(owners ? { owners } : {}),
        customObjects,
        properties: Object.fromEntries(
            HUBSPOT_OBJECTS.flatMap((object, index) => {
                const list = lists[index];
                return list.status === 'fulfilled'
                    ? [[object, list.value]]
                    : [];
            }),
        ),
    };
};

/**
 * A custom object's table, named from the object's internal name, which
 * HubSpot never changes, and labelled as HubSpot shows it: the record's
 * columns, then a column per property, dropdowns with their labels.
 */
const toHubspotCustomObjectTable = (
    { objectTypeId, name, label, properties }: HubspotCustomObject,
    ownerLabels: HubspotOwnerLabels,
): LiveCatalogTable => {
    const declared = toHubspotObjectTable(toLiveModelName(name), objectTypeId);
    return {
        ...declared,
        label,
        columns: [
            ...declared.columns,
            ...toHubspotPropertyColumns(
                properties,
                ownerLabels,
                HUBSPOT_RECORD_COLUMN_KEYS,
            ),
        ],
    };
};

const metadataSchema = z.object({
    properties: z.record(
        z.string(),
        propertiesSchema.optional().catch(undefined),
    ),
    // Active owners first; absent without the owners scope
    owners: z.array(ownerSchema.optional().catch(undefined)).optional(),
    // None without the custom object scopes
    customObjects: z
        .array(customObjectSchema.optional().catch(undefined))
        .optional(),
});

/**
 * What HubSpot offers: each CRM object's records and the pipeline stages,
 * then what a Refresh finds: the properties the account has on every
 * object, and a table per custom object.
 */
export const hubspotCatalog = defineLiveCatalog<
    ApiConnectorType.HUBSPOT,
    z.infer<typeof metadataSchema>
>({
    kind: 'records',
    tables: HUBSPOT_TABLES,
    scan: scanHubspotProperties,
    metadata: metadataSchema,
    extend: ({ properties, owners, customObjects }) => {
        const ownerLabels = toHubspotOwnerLabels(owners);
        return {
            columns: Object.fromEntries(
                HUBSPOT_OBJECTS.map((object) => [
                    object,
                    toHubspotPropertyColumns(
                        readHubspotProperties(properties, object),
                        ownerLabels,
                        HUBSPOT_RECORD_COLUMN_KEYS,
                    ),
                ]),
            ),
            tables: (customObjects ?? []).flatMap((object) =>
                object ? [toHubspotCustomObjectTable(object, ownerLabels)] : [],
            ),
        };
    },
});
