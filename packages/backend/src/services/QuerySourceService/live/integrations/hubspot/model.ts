import {
    ApiConnectorType,
    DimensionType,
    FilterOperator,
    getHubspotPropertiesPath,
    HUBSPOT_OBJECTS,
    HUBSPOT_OWNERS_PATH,
    HUBSPOT_SCHEMAS_PATH,
    MetricType,
    type HubspotObject,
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
    HUBSPOT_CUSTOM_OBJECT_ID,
    HUBSPOT_LABEL_SUFFIX,
    HUBSPOT_MAX_FILTERS,
    HUBSPOT_MAX_ROWS,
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
export const HUBSPOT_CATALOG: LiveCatalog = {
    kind: 'records',
    tables: [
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
    ],
};

const OBJECT_AI_HINT = `Read live from HubSpot search, one row per record; listing reads at most ${HUBSPOT_MAX_ROWS.toLocaleString('en-US')} records. Count is HubSpot's search total for the filters (one call, any size) and cannot be split by any field: query Count alone with filters, or list records without Count. At most ${HUBSPOT_MAX_FILTERS} filters per query. Dropdown properties come as two fields: the internal value and the label HubSpot shows; filter the label field with labels and the internal-value field with internal values. Checkbox (multi-select) values are separated by semicolons. Text 'contains' matches whole words or part of a word. Most hs_ properties start hidden. Pipelines and stages also come as two fields, the ID and the name HubSpot shows, and so do owners and teams once the token can read owners (otherwise they show IDs only), so no merge is needed for names; the Pipeline stages explore adds stage order, probability and whether a stage is closed.`;

/** The record's ID and dates, as every object's model names them. */
const RECORD_DIMENSIONS: LiveModelDimension[] = [
    {
        name: 'record_id',
        column: 'id',
        label: 'Record ID',
        description: "HubSpot's ID for the record.",
    },
    {
        column: 'created_at',
        label: 'Create Date',
        description: 'When the record was created, in UTC.',
    },
    {
        column: 'updated_at',
        label: 'Last Modified Date',
        description: 'When the record last changed, in UTC.',
    },
];

/** HubSpot search's total, as Count. */
const toCountMetric = (description: string): LiveModelMetric => ({
    name: 'count',
    column: 'total',
    label: 'Count',
    type: MetricType.NUMBER,
    description,
    aiHint: "HubSpot's search total: cannot be split by any field. Query it alone with filters, or list records without it.",
});

/** One CRM object's default model, named like its table. */
const toHubspotObjectModel = (object: HubspotObject): LiveDefaultModel => {
    const label = `${object.charAt(0).toUpperCase()}${object.slice(1)}`;
    return {
        name: object,
        table: object,
        label,
        description: `${label} in HubSpot, one row per record, with their properties.`,
        aiHint: OBJECT_AI_HINT,
        dimensions: RECORD_DIMENSIONS,
        metrics: [toCountMetric(`Number of ${object} that match the filters.`)],
    };
};

const HUBSPOT_PIPELINE_STAGES_MODEL: LiveDefaultModel = {
    name: 'pipeline_stages',
    table: 'pipeline_stages',
    label: 'Pipeline stages',
    description:
        'Deal and ticket pipelines in HubSpot and their stages, one row per stage, with the names HubSpot shows.',
    aiHint: 'Use to translate IDs: Stage ID matches Deal Stage (internal value) on deals and Ticket status (internal value) on tickets; Pipeline ID matches Pipeline (internal value). Filter Object to Deals or Tickets to read only one. No metrics; count rows if needed.',
    dimensions: [
        {
            column: 'object_type',
            label: 'Object',
            description: 'Object the pipeline belongs to: Deals or Tickets.',
        },
        {
            column: 'pipeline_id',
            label: 'Pipeline ID',
            description: "Pipeline's internal ID, as records store it.",
            aiHint: 'Matches Pipeline (internal value) on deals and tickets.',
        },
        {
            column: 'pipeline_label',
            label: 'Pipeline',
            description: 'Pipeline name as HubSpot shows it.',
        },
        {
            column: 'pipeline_display_order',
            label: 'Pipeline order',
            description:
                "Pipeline's display order in HubSpot; lower comes first.",
        },
        {
            column: 'stage_id',
            label: 'Stage ID',
            description: "Stage's internal ID, as records store it.",
            aiHint: 'Matches Deal Stage (internal value) on deals and Ticket status (internal value) on tickets.',
        },
        {
            column: 'stage_label',
            label: 'Stage',
            description: 'Stage name as HubSpot shows it.',
        },
        {
            column: 'stage_display_order',
            label: 'Stage order',
            description:
                "Stage's display order in its pipeline; lower comes first.",
        },
        {
            column: 'probability',
            label: 'Deal probability',
            description:
                'For deal stages, the probability that a deal in this stage closes as won, from 0 to 1. Empty for ticket stages.',
        },
        {
            column: 'is_closed',
            label: 'Is closed',
            description:
                'Whether records in this stage are closed: won or lost deals, or closed tickets.',
        },
    ],
    metrics: [],
};

/** Deals first: an integration's first explore is its main one. */
export const HUBSPOT_MODELS = [
    ...HUBSPOT_OBJECTS.map(toHubspotObjectModel),
    HUBSPOT_PIPELINE_STAGES_MODEL,
];

export const HUBSPOT_EXPLORES = buildLiveExploreDefinitions(
    HUBSPOT_CATALOG,
    HUBSPOT_MODELS,
);

export const [
    HUBSPOT_DEALS_EXPLORE,
    HUBSPOT_CONTACTS_EXPLORE,
    HUBSPOT_COMPANIES_EXPLORE,
    HUBSPOT_TICKETS_EXPLORE,
    HUBSPOT_LEADS_EXPLORE,
    HUBSPOT_PIPELINE_STAGES_EXPLORE,
] = HUBSPOT_EXPLORES;

/** Properties the declared fields already read. */
const DECLARED_PROPERTIES = new Set([
    'hs_object_id',
    'createdate',
    'hs_createdate',
    'hs_lastmodifieddate',
    'lastmodifieddate',
]);

/** One object's property list from a scan; anything else reads as none. */
export const readHubspotProperties = (
    scanned: unknown,
    object: string,
): unknown =>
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

const MAX_LISTED_OPTIONS = 15;

/**
 * Pipelines and stages whose values are ids (tickets' stages are 1, 2, ...),
 * so their descriptions list every value with its label.
 */
const PIPELINE_PROPERTIES = new Set([
    'pipeline',
    'dealstage',
    'hs_pipeline',
    'hs_pipeline_stage',
]);

// Internal names are lowercase letters, digits and underscores
const PROPERTY_NAME = /^[a-z][a-z0-9_]*$/;

/** HubSpot's own hs_ properties people read often; other hs_ ones start hidden. */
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

/** The property a field reads: itself, or the one a label field shows. */
export const toHubspotPropertyName = (apiName: string) =>
    apiName.endsWith(HUBSPOT_LABEL_SUFFIX)
        ? apiName.slice(0, -HUBSPOT_LABEL_SUFFIX.length)
        : apiName;

export const isHubspotSystemField = (apiName: string) => {
    const property = toHubspotPropertyName(apiName);
    return property.startsWith('hs_') && !USEFUL_HS_PROPERTIES.has(property);
};

/**
 * Names properties can't take: the declared fields and Count. A property
 * named like one gets a prefix, from its name alone, so it never changes.
 */
const RESERVED_NAMES = new Set([
    // Every object's explore has the same declared fields
    ...HUBSPOT_DEALS_EXPLORE.dimensions.map(({ name }) => name),
    ...HUBSPOT_DEALS_EXPLORE.metrics.map(({ name }) => name),
]);

const toDimensionName = (property: string) =>
    RESERVED_NAMES.has(property) ? `property_${property}` : property;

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

const describeProperty = ({ label, description }: HubspotProperty) => {
    // HubSpot's own descriptions often end without a full stop
    const own = description?.trim().replace(/([^.!?])$/, '$1.');
    return own || `The ${label} property in HubSpot.`;
};

/** How to filter a property: its option names, checkbox and text rules. */
const hintProperty = ({ name, type, fieldType, options }: HubspotProperty) => {
    const listed = PIPELINE_PROPERTIES.has(name)
        ? (options ?? [])
        : (options ?? []).slice(0, MAX_LISTED_OPTIONS);
    const more = (options ?? []).length - listed.length;
    return [
        type === 'enumeration' && listed.length > 0
            ? `Values are HubSpot's internal option names: ${listed
                  .map(({ value, label: title }) =>
                      value === title ? value : `${value} (${title})`,
                  )
                  .join(', ')}${more > 0 ? ` and ${more} more` : ''}.`
            : '',
        fieldType === 'checkbox'
            ? 'Checkbox values are separated by semicolons.'
            : '',
        type === 'string'
            ? "Text 'contains' matches whole words or part of one word."
            : '',
    ]
        .filter(Boolean)
        .join(' ');
};

/** How to filter an owner or team field by ID. */
const hintIds = ({ name, label, fieldType }: HubspotProperty) =>
    [
        `Values are HubSpot ${
            TEAM_PROPERTIES.has(name) ? 'team' : 'owner'
        } IDs; the "${label}" field shows names.`,
        fieldType === 'checkbox'
            ? 'Several IDs are separated by semicolons.'
            : '',
    ]
        .filter(Boolean)
        .join(' ');

/**
 * Labels by internal value for a dropdown whose labels differ from its
 * values, such as deal stages and ticket pipeline stages; none otherwise.
 */
const toValueLabels = ({
    type,
    options,
}: HubspotProperty): Record<string, string> | null => {
    if (type !== 'enumeration' || !options || options.length === 0) {
        return null;
    }
    return options.some(({ value, label }) => value !== label)
        ? Object.fromEntries(options.map(({ value, label }) => [value, label]))
        : null;
};

/** How to filter a label field: the labels it shows, which filters take. */
const hintLabels = (
    property: HubspotProperty,
    valueLabels: Record<string, string>,
) => {
    const labels = [...new Set(Object.values(valueLabels))];
    const listed = PIPELINE_PROPERTIES.has(property.name)
        ? labels
        : labels.slice(0, MAX_LISTED_OPTIONS);
    const more = labels.length - listed.length;
    return [
        `Filter with these labels: ${listed.join(', ')}${
            more > 0 ? ` and ${more} more` : ''
        }.`,
        property.fieldType === 'checkbox'
            ? 'Checkbox values are separated by semicolons.'
            : '',
        `The raw field is renamed "${property.label} (internal value)".`,
    ]
        .filter(Boolean)
        .join(' ');
};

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

/**
 * A column and a dimension per property of the object, people's own before
 * HubSpot's hs_ ones; a dropdown, owner or team property adds a column of
 * the labels HubSpot shows. Owner and team properties get names from the
 * owners a scan read. Unknown types and unreadable lists add nothing.
 * Column keys come from the property's name, after the `taken` ones.
 */
export const toHubspotPropertyColumns = (
    properties: unknown,
    ownerLabels: HubspotOwnerLabels = NO_OWNER_LABELS,
    taken: Iterable<string> = [],
): { columns: LiveCatalogColumn[]; dimensions: LiveModelDimension[] } => {
    const parsed = propertiesSchema.safeParse(properties);
    if (!parsed.success) {
        return { columns: [], dimensions: [] };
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
        ...RESERVED_NAMES,
        ...scanned.map(({ name }) => toDimensionName(name)),
    ]);
    const keys = new Set(taken);
    const toColumn = (
        vendorKey: string,
        rules: Pick<LiveCatalogColumn, 'type' | 'filterOperators'>,
    ) => {
        const [key] = toUniqueLiveColumnKeys([vendorKey], keys);
        keys.add(key);
        return column({ key, vendorKey, ...rules });
    };
    return scanned.reduce<{
        columns: LiveCatalogColumn[];
        dimensions: LiveModelDimension[];
    }>(
        (result, property) => {
            const idLabels = toIdLabels(property, ownerLabels);
            const aiHint = idLabels
                ? hintIds(property)
                : hintProperty(property);
            const onByDefault = isHubspotSystemField(property.name)
                ? { onByDefault: false }
                : {};
            const raw = toColumn(property.name, PROPERTY_RULES[property.type]);
            const rawDimension: LiveModelDimension = {
                name: toDimensionName(property.name),
                column: raw.key,
                label: property.label,
                description: describeProperty(property),
                ...(aiHint ? { aiHint } : {}),
                ...onByDefault,
            };
            const labelName = `${rawDimension.name}_label`;
            const valueLabels = idLabels ?? toValueLabels(property);
            if (!valueLabels || names.has(labelName)) {
                return {
                    columns: [...result.columns, raw],
                    dimensions: [...result.dimensions, rawDimension],
                };
            }
            names.add(labelName);
            const labels = toColumn(`${property.name}${HUBSPOT_LABEL_SUFFIX}`, {
                type: DimensionType.STRING,
                filterOperators: withPresence(HUBSPOT_CHOICE_FILTERS),
            });
            return {
                columns: [...result.columns, raw, labels],
                dimensions: [
                    ...result.dimensions,
                    {
                        ...rawDimension,
                        // The label field takes HubSpot's own name for it
                        label: `${property.label} (internal value)`,
                    },
                    {
                        name: labelName,
                        column: labels.key,
                        label: property.label,
                        description: idLabels
                            ? `${property.label} as HubSpot shows it, using the name rather than the ID.`
                            : `${property.label} as HubSpot shows it, using the option's label rather than its internal value.`,
                        aiHint: hintLabels(property, valueLabels),
                        valueLabels,
                        ...onByDefault,
                    },
                ],
            };
        },
        { columns: [], dimensions: [] },
    );
};

/**
 * The object's explore with a dimension per property after its own (see
 * `toHubspotPropertyColumns`); the vendor's hs_ ones start off.
 */
export const withHubspotPropertyFields = <D extends LiveExploreDefinition>(
    definition: D,
    properties: unknown,
    ownerLabels: HubspotOwnerLabels = NO_OWNER_LABELS,
): D => {
    const { columns, dimensions } = toHubspotPropertyColumns(
        properties,
        ownerLabels,
        [...definition.dimensions, ...definition.metrics].map(
            (field) => field.column ?? toLiveColumnKey(field.apiName),
        ),
    );
    if (columns.length === 0) {
        return definition;
    }
    const scanned = buildLiveExploreDefinition(
        {
            name: definition.table ?? definition.name,
            columns,
            maxDimensions: null,
            maxMetrics: null,
            dateRange: null,
            incompatible: [],
        },
        {
            name: definition.name,
            table: definition.table ?? definition.name,
            label: definition.label,
            description: definition.description,
            dimensions,
            metrics: [],
        },
    );
    return {
        ...definition,
        dimensions: [...definition.dimensions, ...scanned.dimensions],
    };
};

/**
 * A custom object's table and default model, named from the object's
 * internal name, which HubSpot never changes: the record's ID and dates, a
 * Count, and a field per property, dropdowns with their labels. The model
 * starts off, so an admin turns on the objects people need.
 */
export const toHubspotCustomObjectTable = (
    { objectTypeId, name, label, properties }: HubspotCustomObject,
    ownerLabels?: HubspotOwnerLabels,
): { table: LiveCatalogTable; model: LiveDefaultModel } => {
    const tableName = toLiveModelName(name);
    const declared = toHubspotObjectTable(tableName, objectTypeId);
    const scanned = toHubspotPropertyColumns(
        properties,
        ownerLabels,
        declared.columns.map(({ key }) => key),
    );
    return {
        table: {
            ...declared,
            columns: [...declared.columns, ...scanned.columns],
        },
        model: {
            name: tableName,
            table: tableName,
            onByDefault: false,
            label,
            description: `${label}, a HubSpot custom object, one row per record, with their properties.`,
            aiHint: `Read live from HubSpot search, one row per record; listing reads at most ${HUBSPOT_MAX_ROWS.toLocaleString('en-US')} records. Count is HubSpot's search total for the filters (one call, any size) and cannot be split by any field: query Count alone with filters, or list records without Count. At most ${HUBSPOT_MAX_FILTERS} filters per query. Dropdown properties come as two fields: the internal value and the label HubSpot shows. Owner properties also come as two fields, the ID and the owner's name, once the token can read owners. Checkbox (multi-select) values are separated by semicolons. Text 'contains' matches whole words or part of a word.`,
            dimensions: [...RECORD_DIMENSIONS, ...scanned.dimensions],
            metrics: [
                toCountMetric(
                    `Number of ${label} records that match the filters.`,
                ),
            ],
        },
    };
};

/** A custom object's explore: its default model over its table. */
export const toHubspotCustomObjectExplore = (
    object: HubspotCustomObject,
    ownerLabels?: HubspotOwnerLabels,
): LiveExploreDefinition => {
    const { table, model } = toHubspotCustomObjectTable(object, ownerLabels);
    return buildLiveExploreDefinition(table, model);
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
 * Active owners, then archived ones, whose names label owner fields. A token
 * without the owners scope reads none, so owner fields keep their IDs.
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
 * leaves the explores in place and querying them says which scope is missing.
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
 * Reads each object's properties, which become its explore's fields: one
 * call per object. An object the token can't read is left out, so the others
 * still build and querying it says which scope is missing. Then reads the
 * owners, whose names label owner fields, and the custom objects. Any other
 * failure, such as a timeout or rate limit, fails the scan and keeps the last
 * one.
 */
export const scanHubspotProperties = async ({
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

export const hubspotModel: LiveModel<ApiConnectorType.HUBSPOT> =
    defineLiveCatalogModel({
        catalog: HUBSPOT_CATALOG,
        models: HUBSPOT_MODELS,
        // Every object's table gets the properties the account has
        scan: scanHubspotProperties,
        metadata: z.object({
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
        }),
        extend: ({ properties, owners, customObjects }) => {
            const ownerLabels = toHubspotOwnerLabels(owners);
            const scanned = HUBSPOT_OBJECTS.map((object) => ({
                object,
                ...toHubspotPropertyColumns(
                    readHubspotProperties(properties, object),
                    ownerLabels,
                    RECORD_COLUMNS.map(({ key }) => key),
                ),
            }));
            // Then a table per custom object
            const custom = (customObjects ?? []).flatMap((object) =>
                object ? [toHubspotCustomObjectTable(object, ownerLabels)] : [],
            );
            return {
                catalog: {
                    columns: Object.fromEntries(
                        scanned.map(({ object, columns }) => [object, columns]),
                    ),
                    tables: custom.map(({ table }) => table),
                },
                fields: Object.fromEntries(
                    scanned.map(({ object, columns, dimensions }) => {
                        const table = toHubspotObjectTable(object);
                        const model = toHubspotObjectModel(object);
                        return [
                            object,
                            pickLiveFields(
                                buildLiveExploreDefinition(
                                    {
                                        ...table,
                                        columns: [...table.columns, ...columns],
                                    },
                                    {
                                        ...model,
                                        dimensions: [
                                            ...model.dimensions,
                                            ...dimensions,
                                        ],
                                    },
                                ),
                            ),
                        ];
                    }),
                ),
                explores: custom.map(({ table, model }) =>
                    buildLiveExploreDefinition(table, model),
                ),
            };
        },
    });
