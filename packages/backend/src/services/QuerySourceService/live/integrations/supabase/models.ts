import { type LiveModels } from '../../sdk';

/** What the agent should know about any table explore. */
const TABLE_AI_HINT =
    'Read live from the Supabase Data API (PostgREST), one row per record of the table. There are no metrics: count, sum or average by aggregating rows. Filters, sorts and the row limit run in Supabase; one query reads at most 4,999 rows, so filter large tables.';

/** No declared models: one model per table or view a Refresh finds, described as rows read live. */
export const supabaseModels: LiveModels = {
    declared: [],
    describeTable: (table) => ({
        description: `Rows of the ${table.apiName ?? table.name} table or view in a Supabase project, read live through its Data API, one row per record.`,
        aiHint: TABLE_AI_HINT,
    }),
};
