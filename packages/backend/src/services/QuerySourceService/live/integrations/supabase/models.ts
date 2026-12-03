import {
    buildLiveExploreDefinition,
    type LiveCatalogColumn,
    type LiveCatalogTable,
    type LiveDefaultModel,
    type LiveDimensionDefinition,
    type LiveExploreDefinition,
    type LiveModels,
} from '../../sdk';
import {
    readSupabaseColumns,
    toSupabaseTable,
    type SupabaseColumn,
} from './catalog';

/** What the agent should know about any table explore. */
const TABLE_AI_HINT =
    'Read live from the Supabase Data API (PostgREST), one row per record of the table. There are no metrics: count, sum or average by aggregating rows. Filters, sorts and the row limit run in Supabase; one query reads at most 4,999 rows, so filter large tables.';

/** A column's field name: lowercase letters, digits and underscores. */
const toBaseFieldName = (column: string) =>
    column
        .toLowerCase()
        .replace(/[^a-z0-9_]+/g, '_')
        .replace(/^_+|_+$/g, '') || 'column';

/** "created_at" reads as "Created at". */
const toLabel = (column: string) => {
    const words = column.replace(/_+/g, ' ').trim();
    return words ? `${words[0].toUpperCase()}${words.slice(1)}` : column;
};

/**
 * A column's comment, or its name and Postgres type. PostgREST appends key
 * notes such as "<pk/>" to comments, which are left out.
 */
const toDescription = ({
    vendorKey,
    description,
    vendorType,
}: LiveCatalogColumn) => {
    const comment = (description ?? '')
        .replace(/<(pk|fk)[^>]*\/>/g, '')
        .replace(/^Note:\s*/m, '')
        .trim();
    return comment || `${vendorKey}${vendorType ? ` (${vendorType})` : ''}`;
};

/**
 * The model of a table or view: a dimension per column, named from the
 * column's name, with a suffix when an earlier column has the name. Every
 * table starts on.
 */
const toSupabaseModel = (table: LiveCatalogTable): LiveDefaultModel => {
    const vendorName = table.apiName ?? table.name;
    const taken = new Set<string>();
    return {
        name: table.name,
        table: table.name,
        label: toLabel(vendorName),
        description: `Rows of the ${vendorName} table or view in a Supabase project, read live through its Data API, one row per record.`,
        aiHint: TABLE_AI_HINT,
        dimensions: table.columns.map((col) => {
            const base = toBaseFieldName(col.vendorKey);
            let name = base;
            for (let suffix = 2; taken.has(name); suffix += 1) {
                name = `${base}_${suffix}`;
            }
            taken.add(name);
            return {
                ...(name !== col.key ? { name } : {}),
                column: col.key,
                label: toLabel(col.vendorKey),
                description: toDescription(col),
            };
        }),
        metrics: [],
    };
};

const toExplore = (table: LiveCatalogTable): LiveExploreDefinition =>
    buildLiveExploreDefinition(table, toSupabaseModel(table));

/** One table or view as an explore: its model over its catalog table. */
export const toSupabaseTableExplore = (
    table: string,
    definition: unknown,
): LiveExploreDefinition =>
    toExplore(toSupabaseTable(table, readSupabaseColumns(definition)));

/** One dimension per column of a table, as its explore has them. */
export const toSupabaseDimensions = (
    columns: SupabaseColumn[],
): LiveDimensionDefinition[] =>
    toExplore(toSupabaseTable('table', columns)).dimensions;

/** No declared models: one model per table or view a Refresh finds. */
export const supabaseModels: LiveModels = {
    declared: [],
    toModel: toSupabaseModel,
};
