import {
    buildLiveExploreDefinition,
    buildLiveExploreDefinitions,
    type LiveCatalogTable,
    type LiveDefaultModel,
    type LiveExploreDefinition,
    type LiveModelDimension,
    type LiveModels,
} from '../../sdk';
import {
    AIRTABLE_TABLES,
    toAirtableRecordsTable,
    type AirtableTable,
} from './catalog';

/** What the agent should know about any table explore. */
const RECORDS_AI_HINT =
    'Read live from the Airtable Web API, one row per record of the table. There are no metrics: count, sum or average by aggregating rows, e.g. count records per week of Created time. Filters, sorts and the row limit run in Airtable; one query reads at most 4,999 records, so filter large tables. Linked records read as record ids, lookups as the looked-up values, people as their names.';

/** The dimensions over every record's id and creation time. */
const RECORD_DIMENSIONS: LiveModelDimension[] = [
    {
        name: 'record_id',
        column: 'id',
        label: 'Record ID',
        description: "The record's Airtable id, rec followed by 14 characters.",
    },
    {
        column: 'created_time',
        label: 'Created time',
        description: 'When the record was created, in UTC.',
    },
];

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

/** A field's dimension name: lowercase letters, digits and underscores. */
const toBaseFieldName = (field: string) =>
    field
        .toLowerCase()
        .replace(/[^a-z0-9_]+/g, '_')
        .replace(/^_+|_+$/g, '') || 'field';

/**
 * The model of one table's records: the record id, the creation time and a
 * dimension per field, named from the field's label, with a suffix when
 * an earlier field has the name. On from the start, since the tables are
 * the base.
 */
const toAirtableRecordsModel = (table: LiveCatalogTable): LiveDefaultModel => {
    const label = table.label ?? table.name;
    const taken = new Set(
        RECORD_DIMENSIONS.map(({ name, column: key }) => name ?? key),
    );
    const fields = table.columns.filter(
        (col) => !RECORD_DIMENSIONS.some(({ column: key }) => key === col.key),
    );
    return {
        name: table.name,
        table: table.name,
        label,
        description:
            table.description ??
            `Records of the ${label} table in an Airtable base, read live through the Airtable Web API, one row per record.`,
        aiHint: RECORDS_AI_HINT,
        dimensions: [
            ...RECORD_DIMENSIONS,
            ...fields.map((col) => {
                const fieldLabel = col.label ?? col.vendorKey;
                const base = toBaseFieldName(fieldLabel);
                let name = base;
                for (let suffix = 2; taken.has(name); suffix += 1) {
                    name = `${base}_${suffix}`;
                }
                taken.add(name);
                return {
                    ...(name !== col.key ? { name } : {}),
                    column: col.key,
                    label: fieldLabel,
                    description:
                        col.description ?? `${fieldLabel} (${col.vendorType})`,
                };
            }),
        ],
        metrics: [],
    };
};

/** One table's explore: its model over its catalog table. */
export const toAirtableTableExplore = (
    table: AirtableTable,
): LiveExploreDefinition => {
    const catalogTable = toAirtableRecordsTable(table);
    return buildLiveExploreDefinition(
        catalogTable,
        toAirtableRecordsModel(catalogTable),
    );
};

/** The tables model, then one model per table of the base. */
export const airtableModels: LiveModels = {
    declared: AIRTABLE_MODELS,
    toModel: toAirtableRecordsModel,
};
