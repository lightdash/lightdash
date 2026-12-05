import {
    HUBSPOT_OBJECTS,
    MetricType,
    type HubspotObject,
} from '@lightdash/common';
import {
    buildLiveExploreDefinitions,
    type LiveCatalogColumn,
    type LiveDefaultModel,
    type LiveModelDimension,
    type LiveModelMetric,
    type LiveModels,
} from '../../sdk';
import { HUBSPOT_MAX_FILTERS, HUBSPOT_MAX_ROWS } from './api';
import { HUBSPOT_TABLES } from './catalog';

const CUSTOM_OBJECT_AI_HINT = `Read live from HubSpot search, one row per record; listing reads at most ${HUBSPOT_MAX_ROWS.toLocaleString('en-US')} records. Count alone is HubSpot's search total for the filters (one call, any size); split by fields, it counts the records read, so it covers at most ${HUBSPOT_MAX_ROWS.toLocaleString('en-US')} records. At most ${HUBSPOT_MAX_FILTERS} filters per query. Dropdown properties come as two fields: the internal value and the label HubSpot shows. Owner properties also come as two fields, the ID and the owner's name, once the token can read owners. Checkbox (multi-select) values are separated by semicolons. Text 'contains' matches whole words or part of a word.`;

const COUNT_AI_HINT = `Number of records. Alone, it is HubSpot's search total for the filters (one call, any size); split by fields, it counts the records read, at most ${HUBSPOT_MAX_ROWS.toLocaleString('en-US')}.`;

const OBJECT_AI_HINT = `Read live from HubSpot search, one row per record; listing reads at most ${HUBSPOT_MAX_ROWS.toLocaleString('en-US')} records. Count alone is HubSpot's search total for the filters (one call, any size); split by fields, it counts the records read, so it covers at most ${HUBSPOT_MAX_ROWS.toLocaleString('en-US')} records. At most ${HUBSPOT_MAX_FILTERS} filters per query. Dropdown properties come as two fields: the internal value and the label HubSpot shows; filter the label field with labels and the internal-value field with internal values. Checkbox (multi-select) values are separated by semicolons. Text 'contains' matches whole words or part of a word. Most hs_ properties start hidden. Pipelines and stages also come as two fields, the ID and the name HubSpot shows, and so do owners and teams once the token can read owners (otherwise they show IDs only), so no merge is needed for names; the Pipeline stages explore adds stage order, probability and whether a stage is closed.`;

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

/** Count: COUNT over the record IDs, or HubSpot search's total when queried alone. */
const toCountMetric = (description: string): LiveModelMetric => ({
    name: 'count',
    column: 'total',
    label: 'Count',
    type: MetricType.COUNT,
    description,
    aiHint: COUNT_AI_HINT,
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
 * so their hints list every value with its label.
 */
const PIPELINE_PROPERTIES = new Set([
    'pipeline',
    'dealstage',
    'hs_pipeline',
    'hs_pipeline_stage',
]);

/** As many of a property's options as a hint lists, and how many it leaves out. */
const listOptions = <T>({ vendorKey }: LiveCatalogColumn, options: T[]) => {
    const listed = PIPELINE_PROPERTIES.has(vendorKey)
        ? options
        : options.slice(0, MAX_LISTED_OPTIONS);
    return { listed, more: options.length - listed.length };
};

const join = (...sentences: (string | false | undefined)[]) =>
    sentences.filter(Boolean).join(' ') || undefined;

/**
 * A property's field: how to filter it, by its option names, checkbox and
 * text rules. One with a column of labels or names is marked as the
 * internal value, so that column's field keeps HubSpot's name for it.
 */
const describeProperty = (
    col: LiveCatalogColumn,
    shown: LiveCatalogColumn | undefined,
) => {
    const { listed, more } = listOptions(col, col.options ?? []);
    return {
        ...(shown ? { label: `${col.label} (internal value)` } : {}),
        aiHint: join(
            shown?.derived?.as === 'name' &&
                `Values are HubSpot IDs; the "${shown.label}" field shows names.`,
            listed.length > 0 &&
                `Values are HubSpot's internal option names: ${listed
                    .map(({ value, label }) =>
                        value === label ? value : `${value} (${label})`,
                    )
                    .join(', ')}${more > 0 ? ` and ${more} more` : ''}.`,
            col.multiple && 'Checkbox values are separated by semicolons.',
            col.vendorType === 'string' &&
                "Text 'contains' matches whole words or part of one word.",
        ),
    };
};

/** A label field: the labels it shows, which filters take. */
const describeLabels = (
    col: LiveCatalogColumn,
    property: LiveCatalogColumn | undefined,
) => {
    const { listed, more } = listOptions(property ?? col, [
        ...new Set((col.options ?? []).map(({ label }) => label)),
    ]);
    return {
        aiHint: join(
            `Filter with these labels: ${listed.join(', ')}${
                more > 0 ? ` and ${more} more` : ''
            }.`,
            col.multiple && 'Checkbox values are separated by semicolons.',
            `The raw field is renamed "${col.label} (internal value)".`,
        ),
    };
};

/**
 * Each CRM object's model and the pipeline stages. A custom object's model
 * starts off, so an admin turns on the objects people need. A property with
 * a column of labels is two fields: the label one has HubSpot's name for
 * the property, and the raw one is marked as the internal value.
 */
export const hubspotModels: LiveModels = {
    declared: HUBSPOT_MODELS,
    describeTable: () => ({
        onByDefault: false,
        aiHint: CUSTOM_OBJECT_AI_HINT,
    }),
    describeColumn: (col, table) => {
        if (col.regroup) {
            return { type: MetricType.COUNT, aiHint: COUNT_AI_HINT };
        }
        return col.derived
            ? describeLabels(
                  col,
                  table.columns.find(({ key }) => key === col.derived?.from),
              )
            : describeProperty(
                  col,
                  table.columns.find(
                      ({ derived }) => derived?.from === col.key,
                  ),
              );
    },
};
