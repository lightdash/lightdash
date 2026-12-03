import {
    buildLiveExploreDefinitions,
    type LiveDefaultModel,
    type LiveModels,
} from '../../sdk';
import { AIRTABLE_TABLES } from './catalog';

/** What the agent should know about any table's records explore. */
const RECORDS_AI_HINT =
    'Read live from the Airtable Web API, one row per record of the table. There are no metrics: count, sum or average by aggregating rows, e.g. count records per week of Created time. Filters, sorts and the row limit run in Airtable; one query reads at most 4,999 records, so filter large tables. Linked records read as record ids, lookups as the looked-up values, people as their names.';

/** The tables of the base, one row each. */
const AIRTABLE_TABLES_MODEL: LiveDefaultModel = {
    name: 'tables',
    table: 'tables',
    label: 'Tables',
    description:
        'The tables of an Airtable base, one row per table, with their primary field and number of fields.',
    aiHint: "Lists the base's tables; read a table's records from its own explore. Filters and sorts run in Lightdash.",
    dimensions: [
        {
            name: 'table_id',
            column: 'id',
            label: 'Table ID',
            description:
                "The table's Airtable id, tbl followed by 14 characters.",
        },
        {
            column: 'name',
            label: 'Name',
            description: 'The name of the table.',
        },
        {
            column: 'description',
            label: 'Description',
            description: "The table's description in Airtable.",
        },
        {
            column: 'primary_field',
            label: 'Primary field',
            description: "The name of the table's primary field.",
        },
        {
            column: 'field_count',
            label: 'Fields',
            description: 'How many fields the table has.',
        },
    ],
    metrics: [],
};

export const AIRTABLE_MODELS = [AIRTABLE_TABLES_MODEL];

export const AIRTABLE_EXPLORES = buildLiveExploreDefinitions(
    { tables: AIRTABLE_TABLES },
    AIRTABLE_MODELS,
);

export const [AIRTABLE_TABLES_EXPLORE] = AIRTABLE_EXPLORES;

/**
 * A table's records explore says how it is read, and what it holds when
 * Airtable has no description of the table.
 */
export const airtableModels: LiveModels = {
    declared: AIRTABLE_MODELS,
    describeTable: (table) => ({
        aiHint: RECORDS_AI_HINT,
        ...(table.description
            ? {}
            : {
                  description: `Records of the ${table.label ?? table.name} table in an Airtable base, read live through the Airtable Web API, one row per record.`,
              }),
    }),
};
