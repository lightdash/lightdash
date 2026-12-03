import {
    HUBSPOT_OBJECTS,
    MetricType,
    type HubspotObject,
} from '@lightdash/common';
import {
    buildLiveExploreDefinition,
    buildLiveExploreDefinitions,
    toLiveColumnKey,
    type LiveCatalogColumn,
    type LiveCatalogTable,
    type LiveDefaultModel,
    type LiveExploreDefinition,
    type LiveModelDimension,
    type LiveModelMetric,
    type LiveModels,
} from '../../sdk';
import { HUBSPOT_MAX_FILTERS, HUBSPOT_MAX_ROWS } from './api';
import {
    HUBSPOT_RECORD_COLUMN_KEYS,
    HUBSPOT_TABLES,
    toHubspotPropertyAlias,
    toHubspotPropertyColumns,
    type HubspotOwnerLabels,
} from './catalog';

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
    { tables: HUBSPOT_TABLES },
    HUBSPOT_MODELS,
);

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

const describeProperty = ({ label, description }: LiveCatalogColumn) => {
    // HubSpot's own descriptions often end without a full stop
    const own = description?.trim().replace(/([^.!?])$/, '$1.');
    return own || `The ${label} property in HubSpot.`;
};

/** As many of a property's options as a hint lists, and how many it leaves out. */
const listOptions = <T>({ vendorKey }: LiveCatalogColumn, options: T[]) => {
    const listed = PIPELINE_PROPERTIES.has(vendorKey)
        ? options
        : options.slice(0, MAX_LISTED_OPTIONS);
    return { listed, more: options.length - listed.length };
};

const isCheckbox = ({ facts }: LiveCatalogColumn) =>
    facts?.fieldType === 'checkbox';

/** How to filter a property: its option names, checkbox and text rules. */
const hintProperty = (col: LiveCatalogColumn) => {
    const { listed, more } = listOptions(col, col.options ?? []);
    return [
        listed.length > 0
            ? `Values are HubSpot's internal option names: ${listed
                  .map(({ value, label }) =>
                      value === label ? value : `${value} (${label})`,
                  )
                  .join(', ')}${more > 0 ? ` and ${more} more` : ''}.`
            : '',
        isCheckbox(col) ? 'Checkbox values are separated by semicolons.' : '',
        col.vendorType === 'string'
            ? "Text 'contains' matches whole words or part of one word."
            : '',
    ]
        .filter(Boolean)
        .join(' ');
};

/** How to filter an owner or team field by ID. */
const hintIds = (col: LiveCatalogColumn) =>
    [
        `Values are HubSpot ${col.facts?.ids} IDs; the "${col.label}" field shows names.`,
        isCheckbox(col) ? 'Several IDs are separated by semicolons.' : '',
    ]
        .filter(Boolean)
        .join(' ');

/** How to filter a label field: the labels it shows, which filters take. */
const hintLabels = (
    col: LiveCatalogColumn,
    valueLabels: Record<string, string>,
) => {
    const { listed, more } = listOptions(col, [
        ...new Set(Object.values(valueLabels)),
    ]);
    return [
        `Filter with these labels: ${listed.join(', ')}${
            more > 0 ? ` and ${more} more` : ''
        }.`,
        isCheckbox(col) ? 'Checkbox values are separated by semicolons.' : '',
        `The raw field is renamed "${col.label} (internal value)".`,
    ]
        .filter(Boolean)
        .join(' ');
};

/**
 * A dimension per property column, named as the property goes by; HubSpot's
 * system ones start off. A property with a column of labels becomes two
 * fields: the label field takes HubSpot's name for the property, and the
 * raw one is marked as the internal value.
 */
const toHubspotPropertyDimensions = (
    columns: readonly LiveCatalogColumn[],
): LiveModelDimension[] => {
    const labelColumns = new Map(
        columns.flatMap((col): [string, LiveCatalogColumn][] =>
            typeof col.facts?.labelOf === 'string'
                ? [[col.facts.labelOf, col]]
                : [],
        ),
    );
    return columns
        .filter((col) => col.facts?.labelOf === undefined)
        .flatMap((col) => {
            const aiHint = col.facts?.ids ? hintIds(col) : hintProperty(col);
            const onByDefault = col.system ? { onByDefault: false } : {};
            const raw: LiveModelDimension = {
                name: toHubspotPropertyAlias(col.vendorKey),
                column: col.key,
                label: col.label ?? col.key,
                description: describeProperty(col),
                ...(aiHint ? { aiHint } : {}),
                ...onByDefault,
            };
            const labels = labelColumns.get(col.key);
            if (!labels?.options) {
                return [raw];
            }
            const valueLabels = Object.fromEntries(
                labels.options.map(({ value, label }) => [value, label]),
            );
            return [
                { ...raw, label: `${raw.label} (internal value)` },
                {
                    name: `${raw.name}_label`,
                    column: labels.key,
                    label: raw.label,
                    description: col.facts?.ids
                        ? `${raw.label} as HubSpot shows it, using the name rather than the ID.`
                        : `${raw.label} as HubSpot shows it, using the option's label rather than its internal value.`,
                    aiHint: hintLabels(col, valueLabels),
                    valueLabels,
                    ...onByDefault,
                },
            ];
        });
};

/**
 * The object's explore with a dimension per property after its own, as a
 * Refresh that read `properties` and the owners builds it.
 */
export const withHubspotPropertyFields = <D extends LiveExploreDefinition>(
    definition: D,
    properties: unknown,
    ownerLabels?: HubspotOwnerLabels,
): D => {
    const columns = toHubspotPropertyColumns(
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
            dimensions: toHubspotPropertyDimensions(columns),
            metrics: [],
        },
    );
    return {
        ...definition,
        dimensions: [...definition.dimensions, ...scanned.dimensions],
    };
};

/**
 * A custom object's model, named like its table: the record's ID and
 * dates, a Count, and a field per property. It starts off, so an admin
 * turns on the objects people need.
 */
const toHubspotCustomObjectModel = (
    table: LiveCatalogTable,
): LiveDefaultModel => {
    const label = table.label ?? table.name;
    return {
        name: table.name,
        table: table.name,
        onByDefault: false,
        label,
        description: `${label}, a HubSpot custom object, one row per record, with their properties.`,
        aiHint: `Read live from HubSpot search, one row per record; listing reads at most ${HUBSPOT_MAX_ROWS.toLocaleString('en-US')} records. Count is HubSpot's search total for the filters (one call, any size) and cannot be split by any field: query Count alone with filters, or list records without Count. At most ${HUBSPOT_MAX_FILTERS} filters per query. Dropdown properties come as two fields: the internal value and the label HubSpot shows. Owner properties also come as two fields, the ID and the owner's name, once the token can read owners. Checkbox (multi-select) values are separated by semicolons. Text 'contains' matches whole words or part of a word.`,
        dimensions: [
            ...RECORD_DIMENSIONS,
            ...toHubspotPropertyDimensions(
                table.columns.filter(
                    ({ key }) => !HUBSPOT_RECORD_COLUMN_KEYS.includes(key),
                ),
            ),
        ],
        metrics: [
            toCountMetric(`Number of ${label} records that match the filters.`),
        ],
    };
};

/**
 * Each CRM object's model and the pipeline stages, then one per custom
 * object; every object's model gains a field per property a scan found.
 */
export const hubspotModels: LiveModels = {
    declared: HUBSPOT_MODELS,
    toModel: toHubspotCustomObjectModel,
    toFields: ({ columns }) => ({
        dimensions: toHubspotPropertyDimensions(columns),
    }),
};
